from __future__ import annotations

from datetime import datetime, timedelta, timezone

from pymongo import ASCENDING, DESCENDING, MongoClient
from pymongo.database import Database

from ..core.config import get_settings


_client: MongoClient | None = None


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def get_client() -> MongoClient:
    global _client
    if _client is None:
        settings = get_settings()
        _client = MongoClient(settings.mongo_uri)
    return _client


def get_database() -> Database:
    settings = get_settings()
    return get_client()[settings.mongo_db_name]


def close_mongo_connection() -> None:
    global _client
    if _client is not None:
        _client.close()
        _client = None


def ensure_indexes() -> None:
    db = get_database()

    db.users.create_index([("email", ASCENDING)], unique=True)
    db.channels.create_index([("owner_user_id", ASCENDING)], unique=True)
    db.videos.create_index([("owner_user_id", ASCENDING), ("created_at", DESCENDING)])
    db.videos.create_index([("title", ASCENDING)])
    db.videos.create_index([("video_type", ASCENDING), ("created_at", DESCENDING)])
    db.comments.create_index([("video_id", ASCENDING), ("created_at", DESCENDING)])
    db.reactions.create_index([("user_id", ASCENDING), ("video_id", ASCENDING)], unique=True)
    db.subscriptions.create_index(
        [("subscriber_user_id", ASCENDING), ("channel_id", ASCENDING)],
        unique=True,
    )
    db.sessions.create_index([("token", ASCENDING)], unique=True)
    db.sessions.create_index(
        [("expires_at", ASCENDING)],
        expireAfterSeconds=0,
    )
    db.history.create_index(
        [("user_id", ASCENDING), ("watched_at", DESCENDING)],
    )
    db.history.create_index(
        [("user_id", ASCENDING), ("video_id", ASCENDING)],
        unique=True,
    )


def build_session_expiry() -> datetime:
    settings = get_settings()
    return utc_now() + timedelta(days=settings.session_ttl_days)
