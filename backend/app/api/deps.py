from __future__ import annotations

from datetime import datetime, timezone

from bson import ObjectId
from fastapi import Depends, Header, HTTPException, status
from pymongo.database import Database

from ..db.mongo import get_database


def db_dependency() -> Database:
    return get_database()


def parse_object_id(value: str, label: str) -> ObjectId:
    if not ObjectId.is_valid(value):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"{label} not found",
        )
    return ObjectId(value)


def get_bearer_token(authorization: str | None = Header(default=None)) -> str:
    if not authorization or not authorization.startswith("Bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required",
        )
    return authorization.split(" ", 1)[1]


def get_current_user(
    token: str = Depends(get_bearer_token),
    db: Database = Depends(db_dependency),
):
    session = db.sessions.find_one({"token": token})
    if not session:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session",
        )

    expires_at = session.get("expires_at")
    if isinstance(expires_at, datetime):
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if expires_at <= datetime.now(timezone.utc):
            db.sessions.delete_one({"_id": session["_id"]})
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid or expired session",
            )

    user = db.users.find_one({"_id": session["user_id"]})
    if not user:
        db.sessions.delete_one({"_id": session["_id"]})
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired session",
        )
    return user


def get_optional_user(
    authorization: str | None = Header(default=None),
    db: Database = Depends(db_dependency),
):
    if not authorization or not authorization.startswith("Bearer "):
        return None

    token = authorization.split(" ", 1)[1]
    session = db.sessions.find_one({"token": token})
    if not session:
        return None

    expires_at = session.get("expires_at")
    if isinstance(expires_at, datetime):
        if expires_at.tzinfo is None:
            expires_at = expires_at.replace(tzinfo=timezone.utc)
        if expires_at <= datetime.now(timezone.utc):
            db.sessions.delete_one({"_id": session["_id"]})
            return None

    user = db.users.find_one({"_id": session["user_id"]})
    if not user:
        db.sessions.delete_one({"_id": session["_id"]})
        return None

    return user
