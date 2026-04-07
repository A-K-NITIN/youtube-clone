from __future__ import annotations

import re
import shutil
from pathlib import Path
from typing import Any
from uuid import uuid4

from bson import ObjectId
from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile, status
from pymongo.database import Database

from .deps import db_dependency, get_current_user, get_optional_user, parse_object_id
from ..core.config import get_settings
from ..core.security import generate_token, hash_password, verify_password
from ..db.mongo import build_session_expiry, utc_now
from ..schemas import (
    CommentCreatePayload,
    LoginPayload,
    ReactionPayload,
    SignupPayload,
    UpdateProfilePayload,
    VideoCreatePayload,
    VideoUpdatePayload,
)


router = APIRouter()


def serialize_channel(
    db: Database,
    channel: dict[str, Any],
    viewer_id: ObjectId | None = None,
) -> dict[str, Any]:
    owner = db.users.find_one({"_id": channel["owner_user_id"]})
    subscriber_count = db.subscriptions.count_documents({"channel_id": channel["_id"]})
    is_owner = viewer_id == channel["owner_user_id"] if viewer_id else False
    is_subscribed = False
    if viewer_id and not is_owner:
        is_subscribed = (
            db.subscriptions.count_documents(
                {"subscriber_user_id": viewer_id, "channel_id": channel["_id"]}
            )
            > 0
        )
    video_query: dict[str, Any] = {"channel_id": channel["_id"]}
    if viewer_id != channel["owner_user_id"]:
        video_query["visibility"] = "public"

    videos = [
        serialize_video_summary(db, video, viewer_id=viewer_id)
        for video in db.videos.find(video_query).sort("created_at", -1)
    ]

    return {
        "id": str(channel["_id"]),
        "name": channel["name"],
        "pictureUrl": channel.get("picture_url"),
        "subscriberCount": subscriber_count,
        "isSubscribed": is_subscribed,
        "isOwner": is_owner,
        "createdAt": channel["created_at"],
        "owner": serialize_user(db, owner) if owner else None,
        "videos": videos,
    }


def serialize_user(db: Database, user: dict[str, Any]) -> dict[str, Any]:
    channel = db.channels.find_one({"owner_user_id": user["_id"]})
    return {
        "id": str(user["_id"]),
        "email": user["email"],
        "name": user["name"],
        "pictureUrl": user.get("picture_url"),
        "createdAt": user["created_at"],
        "channel": {
            "id": str(channel["_id"]),
            "name": channel["name"],
            "pictureUrl": channel.get("picture_url"),
            "subscriberCount": db.subscriptions.count_documents({"channel_id": channel["_id"]}),
        }
        if channel
        else None,
    }


def serialize_video_summary(db: Database, video: dict[str, Any], viewer_id: ObjectId | None = None) -> dict[str, Any]:
    channel = db.channels.find_one({"_id": video["channel_id"]})
    likes = db.reactions.count_documents({"video_id": video["_id"], "value": "like"})
    dislikes = db.reactions.count_documents({"video_id": video["_id"], "value": "dislike"})
    comments_count = db.comments.count_documents({"video_id": video["_id"]})
    viewer_reaction = None

    if viewer_id:
        reaction = db.reactions.find_one({"user_id": viewer_id, "video_id": video["_id"]})
        viewer_reaction = reaction["value"] if reaction else None

    return {
        "id": str(video["_id"]),
        "title": video["title"],
        "description": video.get("description", ""),
        "filename": video["filename"],
        "mimeType": video["mime_type"],
        "videoUrl": video["video_url"],
        "thumbnailUrl": video.get("thumbnail_url"),
        "visibility": video["visibility"],
        "videoType": video.get("video_type", "standard"),
        "viewsCount": video.get("views_count", 0),
        "likesCount": likes,
        "dislikesCount": dislikes,
        "commentsCount": comments_count,
        "viewerReaction": viewer_reaction,
        "createdAt": video["created_at"],
        "updatedAt": video["updated_at"],
        "channel": {
            "id": str(channel["_id"]),
            "name": channel["name"],
            "pictureUrl": channel.get("picture_url"),
        }
        if channel
        else None,
    }


def serialize_comment(db: Database, comment: dict[str, Any]) -> dict[str, Any]:
    author = db.users.find_one({"_id": comment["author_user_id"]})
    return {
        "id": str(comment["_id"]),
        "content": comment["content"],
        "videoId": str(comment["video_id"]),
        "createdAt": comment["created_at"],
        "author": {
            "id": str(author["_id"]),
            "name": author["name"],
            "pictureUrl": author.get("picture_url"),
        }
        if author
        else None,
    }


def get_video_or_404(db: Database, video_id: str) -> dict[str, Any]:
    video = db.videos.find_one({"_id": parse_object_id(video_id, "Video")})
    if not video:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Video not found")
    return video


def ensure_video_access(video: dict[str, Any], current_user: dict[str, Any] | None) -> None:
    if video["visibility"] == "private":
        if not current_user or video["owner_user_id"] != current_user["_id"]:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Video is private")


def ensure_mp4(filename: str, mime_type: str) -> None:
    if not filename.lower().endswith(".mp4") and mime_type.lower() != "video/mp4":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only MP4 uploads are supported",
        )


def build_media_url(request: Request, relative_path: str) -> str:
    return f"{str(request.base_url).rstrip('/')}{relative_path}"


def save_upload_file(upload: UploadFile, target_dir: Path, allowed_types: set[str] | None = None) -> tuple[str, str]:
    original_name = upload.filename or ""
    suffix = Path(original_name).suffix.lower()
    mime_type = upload.content_type or "application/octet-stream"

    if allowed_types and mime_type not in allowed_types:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported file type",
        )

    safe_suffix = suffix if suffix else ""
    filename = f"{uuid4().hex}{safe_suffix}"
    destination = target_dir / filename
    upload.file.seek(0)
    with destination.open("wb") as buffer:
        shutil.copyfileobj(upload.file, buffer)
    return filename, mime_type


def delete_media_file(media_url: str | None) -> None:
    if not media_url or "/media/" not in media_url:
        return

    relative_part = media_url.split("/media/", 1)[1].replace("/", "\\")
    settings = get_settings()
    target = Path(settings.media_root) / relative_part
    if target.exists() and target.is_file():
        target.unlink()


def upsert_history_entry(db: Database, user_id: ObjectId, video_id: ObjectId) -> None:
    db.history.update_one(
        {"user_id": user_id, "video_id": video_id},
        {
            "$set": {"watched_at": utc_now()},
            "$setOnInsert": {"_id": ObjectId()},
        },
        upsert=True,
    )


@router.post("/auth/signup", status_code=status.HTTP_201_CREATED)
def signup(payload: SignupPayload, db: Database = Depends(db_dependency)):
    existing_user = db.users.find_one({"email": payload.email.lower()})
    if existing_user:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Email already exists")

    now = utc_now()
    user_id = ObjectId()
    channel_id = ObjectId()
    db.users.insert_one(
        {
            "_id": user_id,
            "email": payload.email.lower(),
            "password_hash": hash_password(payload.password),
            "name": payload.name.strip(),
            "picture_url": payload.picture_url,
            "created_at": now,
        }
    )
    db.channels.insert_one(
        {
            "_id": channel_id,
            "owner_user_id": user_id,
            "name": payload.name.strip(),
            "picture_url": payload.picture_url,
            "created_at": now,
        }
    )

    token = generate_token()
    db.sessions.insert_one(
        {
            "_id": ObjectId(),
            "token": token,
            "user_id": user_id,
            "created_at": now,
            "expires_at": build_session_expiry(),
        }
    )
    user = db.users.find_one({"_id": user_id})
    return {"token": token, "user": serialize_user(db, user)}


@router.post("/auth/login")
def login(payload: LoginPayload, db: Database = Depends(db_dependency)):
    user = db.users.find_one({"email": payload.email.lower()})
    if not user or not verify_password(payload.password, user["password_hash"]):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid email or password",
        )

    token = generate_token()
    db.sessions.insert_one(
        {
            "_id": ObjectId(),
            "token": token,
            "user_id": user["_id"],
            "created_at": utc_now(),
            "expires_at": build_session_expiry(),
        }
    )
    return {"token": token, "user": serialize_user(db, user)}


@router.get("/me")
def get_me(
    current_user: dict[str, Any] = Depends(get_current_user),
    db: Database = Depends(db_dependency),
):
    return {"user": serialize_user(db, current_user)}


@router.patch("/me")
def update_me(
    payload: UpdateProfilePayload,
    current_user: dict[str, Any] = Depends(get_current_user),
    db: Database = Depends(db_dependency),
):
    updates: dict[str, Any] = {}
    channel_updates: dict[str, Any] = {}

    if payload.name is not None:
        updates["name"] = payload.name.strip()
        channel_updates["name"] = payload.name.strip()
    if payload.picture_url is not None:
        updates["picture_url"] = payload.picture_url
        channel_updates["picture_url"] = payload.picture_url

    if updates:
        db.users.update_one({"_id": current_user["_id"]}, {"$set": updates})
        db.channels.update_one({"owner_user_id": current_user["_id"]}, {"$set": channel_updates})

    refreshed_user = db.users.find_one({"_id": current_user["_id"]})
    return {"user": serialize_user(db, refreshed_user)}


@router.get("/channels/{channel_id}")
def get_channel(
    channel_id: str,
    current_user: dict[str, Any] | None = Depends(get_optional_user),
    db: Database = Depends(db_dependency),
):
    channel = db.channels.find_one({"_id": parse_object_id(channel_id, "Channel")})
    if not channel:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Channel not found")
    viewer_id = current_user["_id"] if current_user else None
    return {"channel": serialize_channel(db, channel, viewer_id=viewer_id)}


@router.post("/channels/{channel_id}/subscribe", status_code=status.HTTP_201_CREATED)
def subscribe_to_channel(
    channel_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
    db: Database = Depends(db_dependency),
):
    channel_object_id = parse_object_id(channel_id, "Channel")
    channel = db.channels.find_one({"_id": channel_object_id})
    if not channel:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Channel not found")
    if channel["owner_user_id"] == current_user["_id"]:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You cannot subscribe to your own channel",
        )

    existing = db.subscriptions.find_one(
        {"subscriber_user_id": current_user["_id"], "channel_id": channel_object_id}
    )
    if existing:
        return {"subscribed": True}

    db.subscriptions.insert_one(
        {
            "_id": ObjectId(),
            "subscriber_user_id": current_user["_id"],
            "channel_id": channel_object_id,
            "created_at": utc_now(),
        }
    )
    return {"subscribed": True}


@router.delete("/channels/{channel_id}/subscribe", status_code=status.HTTP_204_NO_CONTENT)
def unsubscribe_from_channel(
    channel_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
    db: Database = Depends(db_dependency),
):
    db.subscriptions.delete_one(
        {
            "subscriber_user_id": current_user["_id"],
            "channel_id": parse_object_id(channel_id, "Channel"),
        }
    )
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/videos")
def list_videos(
    current_user: dict[str, Any] | None = Depends(get_optional_user),
    db: Database = Depends(db_dependency),
):
    viewer_id = current_user["_id"] if current_user else None
    query: dict[str, Any] = {"visibility": "public"}
    videos = [
        serialize_video_summary(db, video, viewer_id=viewer_id)
        for video in db.videos.find(query).sort("created_at", -1)
    ]
    return {"videos": videos}


@router.post("/videos", status_code=status.HTTP_201_CREATED)
def create_video(
    request: Request,
    title: str = Form(min_length=2, max_length=160),
    description: str = Form(default="", max_length=5000),
    visibility: str = Form(default="public"),
    video_type: str = Form(default="standard", alias="videoType"),
    video_file: UploadFile = File(alias="videoFile"),
    thumbnail_file: UploadFile | None = File(default=None, alias="thumbnailFile"),
    current_user: dict[str, Any] = Depends(get_current_user),
    db: Database = Depends(db_dependency),
):
    ensure_mp4(video_file.filename or "", video_file.content_type or "")
    channel = db.channels.find_one({"owner_user_id": current_user["_id"]})
    if not channel:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Channel not found")
    if visibility not in {"public", "private"}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid visibility")
    if video_type not in {"standard", "short"}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid video type")

    settings = get_settings()
    media_root = Path(settings.media_root)
    stored_video_filename, stored_video_mime = save_upload_file(
        video_file,
        media_root / "videos",
    )
    thumbnail_url = None
    if thumbnail_file and thumbnail_file.filename:
        stored_thumb_filename, _ = save_upload_file(
            thumbnail_file,
            media_root / "thumbnails",
            allowed_types={"image/jpeg", "image/png", "image/webp"},
        )
        thumbnail_url = build_media_url(request, f"/media/thumbnails/{stored_thumb_filename}")

    now = utc_now()
    video_id = ObjectId()
    db.videos.insert_one(
        {
            "_id": video_id,
            "channel_id": channel["_id"],
            "owner_user_id": current_user["_id"],
            "title": title.strip(),
            "description": description.strip(),
            "filename": stored_video_filename,
            "mime_type": stored_video_mime,
            "video_url": build_media_url(request, f"/media/videos/{stored_video_filename}"),
            "thumbnail_url": thumbnail_url,
            "visibility": visibility,
            "video_type": video_type,
            "views_count": 0,
            "created_at": now,
            "updated_at": now,
        }
    )
    video = db.videos.find_one({"_id": video_id})
    return {"video": serialize_video_summary(db, video, viewer_id=current_user["_id"])}


@router.get("/videos/{video_id}")
def get_video(
    video_id: str,
    current_user: dict[str, Any] | None = Depends(get_optional_user),
    db: Database = Depends(db_dependency),
):
    video = get_video_or_404(db, video_id)
    ensure_video_access(video, current_user)
    viewer_id = current_user["_id"] if current_user else None
    return {"video": serialize_video_summary(db, video, viewer_id=viewer_id)}


@router.patch("/videos/{video_id}")
def update_video(
    video_id: str,
    payload: VideoUpdatePayload,
    current_user: dict[str, Any] = Depends(get_current_user),
    db: Database = Depends(db_dependency),
):
    video = get_video_or_404(db, video_id)
    if video["owner_user_id"] != current_user["_id"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not allowed")

    updates = payload.model_dump(exclude_none=True)
    if "title" in updates:
        updates["title"] = updates["title"].strip()
    if "description" in updates:
        updates["description"] = updates["description"].strip()
    if updates:
        updates["updated_at"] = utc_now()
        db.videos.update_one({"_id": video["_id"]}, {"$set": updates})

    updated_video = db.videos.find_one({"_id": video["_id"]})
    return {"video": serialize_video_summary(db, updated_video, viewer_id=current_user["_id"])}


@router.delete("/videos/{video_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_video(
    video_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
    db: Database = Depends(db_dependency),
):
    video = get_video_or_404(db, video_id)
    if video["owner_user_id"] != current_user["_id"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not allowed")

    delete_media_file(video.get("video_url"))
    delete_media_file(video.get("thumbnail_url"))
    db.videos.delete_one({"_id": video["_id"]})
    db.comments.delete_many({"video_id": video["_id"]})
    db.reactions.delete_many({"video_id": video["_id"]})
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/videos/{video_id}/view")
def register_view(
    video_id: str,
    current_user: dict[str, Any] | None = Depends(get_optional_user),
    db: Database = Depends(db_dependency),
):
    video = get_video_or_404(db, video_id)
    if video["visibility"] != "public":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Video is private")

    db.videos.update_one({"_id": video["_id"]}, {"$inc": {"views_count": 1}})
    if current_user:
        upsert_history_entry(db, current_user["_id"], video["_id"])
    updated_video = db.videos.find_one({"_id": video["_id"]})
    return {"viewsCount": updated_video["views_count"]}


@router.post("/videos/{video_id}/reaction")
def set_reaction(
    video_id: str,
    payload: ReactionPayload,
    current_user: dict[str, Any] = Depends(get_current_user),
    db: Database = Depends(db_dependency),
):
    video = get_video_or_404(db, video_id)
    ensure_video_access(video, current_user)

    query = {"user_id": current_user["_id"], "video_id": video["_id"]}
    if payload.value is None:
        db.reactions.delete_one(query)
    else:
        db.reactions.update_one(
            query,
            {
                "$set": {
                    "value": payload.value,
                    "updated_at": utc_now(),
                },
                "$setOnInsert": {
                    "_id": ObjectId(),
                    "created_at": utc_now(),
                },
            },
            upsert=True,
        )

    refreshed_video = db.videos.find_one({"_id": video["_id"]})
    return {"video": serialize_video_summary(db, refreshed_video, viewer_id=current_user["_id"])}


@router.get("/videos/{video_id}/comments")
def list_comments(
    video_id: str,
    current_user: dict[str, Any] | None = Depends(get_optional_user),
    db: Database = Depends(db_dependency),
):
    video = get_video_or_404(db, video_id)
    ensure_video_access(video, current_user)

    comments = [
        serialize_comment(db, comment)
        for comment in db.comments.find({"video_id": video["_id"]}).sort("created_at", -1)
    ]
    return {"comments": comments}


@router.post("/videos/{video_id}/comments", status_code=status.HTTP_201_CREATED)
def create_comment(
    video_id: str,
    payload: CommentCreatePayload,
    current_user: dict[str, Any] = Depends(get_current_user),
    db: Database = Depends(db_dependency),
):
    video = get_video_or_404(db, video_id)
    ensure_video_access(video, current_user)

    comment_id = ObjectId()
    db.comments.insert_one(
        {
            "_id": comment_id,
            "video_id": video["_id"],
            "author_user_id": current_user["_id"],
            "content": payload.content.strip(),
            "created_at": utc_now(),
        }
    )
    comment = db.comments.find_one({"_id": comment_id})
    return {"comment": serialize_comment(db, comment)}


@router.delete("/comments/{comment_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_comment(
    comment_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
    db: Database = Depends(db_dependency),
):
    comment = db.comments.find_one({"_id": parse_object_id(comment_id, "Comment")})
    if not comment:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Comment not found")
    if comment["author_user_id"] != current_user["_id"]:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not allowed")

    db.comments.delete_one({"_id": comment["_id"]})
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/search")
def search_videos(
    q: str = Query(min_length=1, max_length=120),
    current_user: dict[str, Any] | None = Depends(get_optional_user),
    db: Database = Depends(db_dependency),
):
    viewer_id = current_user["_id"] if current_user else None
    escaped_query = re.escape(q.strip())
    videos = [
        serialize_video_summary(db, video, viewer_id=viewer_id)
        for video in db.videos.find(
            {
                "visibility": "public",
                "title": {"$regex": escaped_query, "$options": "i"},
            }
        ).sort("created_at", -1)
    ]
    return {"query": q, "videos": videos}


@router.get("/shorts")
def list_shorts(
    current_user: dict[str, Any] | None = Depends(get_optional_user),
    db: Database = Depends(db_dependency),
):
    viewer_id = current_user["_id"] if current_user else None
    videos = [
        serialize_video_summary(db, video, viewer_id=viewer_id)
        for video in db.videos.find(
            {"visibility": "public", "video_type": "short"}
        ).sort("created_at", -1)
    ]
    return {"videos": videos}


@router.get("/history")
def get_history(
    current_user: dict[str, Any] = Depends(get_current_user),
    db: Database = Depends(db_dependency),
):
    history_items = list(
        db.history.find({"user_id": current_user["_id"]}).sort("watched_at", -1)
    )
    videos: list[dict[str, Any]] = []
    for history_item in history_items:
        video = db.videos.find_one({"_id": history_item["video_id"]})
        if not video:
            continue
        if video["visibility"] == "private" and video["owner_user_id"] != current_user["_id"]:
            continue
        video_data = serialize_video_summary(db, video, viewer_id=current_user["_id"])
        video_data["watchedAt"] = history_item["watched_at"]
        videos.append(video_data)
    return {"videos": videos}


@router.get("/feed")
def get_feed(
    current_user: dict[str, Any] = Depends(get_current_user),
    db: Database = Depends(db_dependency),
):
    subscribed_channel_ids = [
        subscription["channel_id"]
        for subscription in db.subscriptions.find({"subscriber_user_id": current_user["_id"]})
    ]
    if not subscribed_channel_ids:
        return {"videos": []}

    videos = [
        serialize_video_summary(db, video, viewer_id=current_user["_id"])
        for video in db.videos.find(
            {"channel_id": {"$in": subscribed_channel_ids}, "visibility": "public"}
        ).sort("created_at", -1)
    ]
    return {"videos": videos}
