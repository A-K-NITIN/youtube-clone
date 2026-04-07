from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


Visibility = Literal["public", "private"]
ReactionValue = Literal["like", "dislike"]
VideoType = Literal["standard", "short"]


class ApiModel(BaseModel):
    model_config = ConfigDict(populate_by_name=True, str_strip_whitespace=True)


class SignupPayload(ApiModel):
    email: str = Field(min_length=5, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str = Field(min_length=6)
    name: str = Field(min_length=2, max_length=80)
    picture_url: str | None = Field(default=None, alias="pictureUrl")


class LoginPayload(ApiModel):
    email: str = Field(min_length=5, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
    password: str = Field(min_length=6)


class UpdateProfilePayload(ApiModel):
    name: str | None = Field(default=None, min_length=2, max_length=80)
    picture_url: str | None = Field(default=None, alias="pictureUrl")


class VideoCreatePayload(ApiModel):
    title: str = Field(min_length=2, max_length=160)
    description: str = Field(default="", max_length=5000)
    filename: str = Field(min_length=4)
    mime_type: str = Field(min_length=3, alias="mimeType")
    video_url: str = Field(min_length=3, alias="videoUrl")
    thumbnail_url: str | None = Field(default=None, alias="thumbnailUrl")
    visibility: Visibility = "public"
    video_type: VideoType = Field(default="standard", alias="videoType")


class VideoUpdatePayload(ApiModel):
    title: str | None = Field(default=None, min_length=2, max_length=160)
    description: str | None = Field(default=None, max_length=5000)
    thumbnail_url: str | None = Field(default=None, alias="thumbnailUrl")
    visibility: Visibility | None = None
    video_type: VideoType | None = Field(default=None, alias="videoType")


class ReactionPayload(ApiModel):
    value: ReactionValue | None = None


class CommentCreatePayload(ApiModel):
    content: str = Field(min_length=1, max_length=1000)
