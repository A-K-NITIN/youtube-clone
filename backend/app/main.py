from __future__ import annotations

from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from .api.routes import router
from .core.config import get_settings
from .db.mongo import close_mongo_connection, ensure_indexes


@asynccontextmanager
async def lifespan(app: FastAPI):
    media_root = Path(settings.media_root)
    (media_root / "videos").mkdir(parents=True, exist_ok=True)
    (media_root / "thumbnails").mkdir(parents=True, exist_ok=True)
    ensure_indexes()
    yield
    close_mongo_connection()


settings = get_settings()
media_root = Path(settings.media_root)
(media_root / "videos").mkdir(parents=True, exist_ok=True)
(media_root / "thumbnails").mkdir(parents=True, exist_ok=True)

app = FastAPI(title=settings.app_name, lifespan=lifespan)
app.add_middleware(
    CORSMiddleware,
    allow_origins=[
        "http://localhost:5173",
        "http://127.0.0.1:5173",
    ],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)
app.mount("/media", StaticFiles(directory=media_root), name="media")
app.include_router(router, prefix=settings.api_prefix, tags=["youtube-clone"])


@app.get("/")
def healthcheck():
    return {"status": "ok", "service": settings.app_name}
