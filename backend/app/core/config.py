from functools import lru_cache
from os import getenv
from pathlib import Path


def _load_dotenv() -> None:
    env_path = Path(__file__).resolve().parents[2] / ".env"
    if not env_path.exists():
        return

    for raw_line in env_path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue

        key, value = line.split("=", 1)
        key = key.strip()
        value = value.strip().strip("'").strip('"')
        if key and getenv(key) is None:
            import os

            os.environ[key] = value


_load_dotenv()


class Settings:
    app_name: str = "YouTube Clone API"
    api_prefix: str = "/api"
    mongo_uri: str = getenv("MONGO_URI", "mongodb://localhost:27017")
    mongo_db_name: str = getenv("MONGO_DB_NAME", "youtube_clone")
    session_ttl_days: int = int(getenv("SESSION_TTL_DAYS", "7"))
    media_root: str = getenv("MEDIA_ROOT", str(Path(__file__).resolve().parents[2] / "media"))


@lru_cache
def get_settings() -> Settings:
    return Settings()
