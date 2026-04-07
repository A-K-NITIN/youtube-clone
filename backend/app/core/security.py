from __future__ import annotations

import hashlib
import hmac
import secrets
from base64 import b64decode, b64encode


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 100_000)
    return f"{b64encode(salt).decode('utf-8')}:{b64encode(digest).decode('utf-8')}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt_b64, digest_b64 = stored_hash.split(":", 1)
        salt = b64decode(salt_b64.encode("utf-8"))
        expected_digest = b64decode(digest_b64.encode("utf-8"))
    except ValueError:
        return False

    actual_digest = hashlib.pbkdf2_hmac("sha256", password.encode("utf-8"), salt, 100_000)
    return hmac.compare_digest(actual_digest, expected_digest)


def generate_token() -> str:
    return secrets.token_urlsafe(32)

