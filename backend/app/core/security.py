"""
Password Hashing, JWT Access token, admin token check
"""

import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from pwdlib import PasswordHash

from app.core.config import settings

_password_hash = PasswordHash.recommended()

class TokenError(Exception):
    """
    Raised when token is invalid or expired
    """

def hash_password(password: str) -> str:
    return _password_hash.hash(password)

def verify_password(password:str, hashed_password:str)-> bool:
    return _password_hash.verify(password, hashed_password)

def create_access_token(subject: str | int, expires_minutes:int | None = None)-> str:
    now = datetime.now(timezone.utc)
    minutes = expires_minutes if expires_minutes is not None else settings.ACCESS_TOKEN_EXPIRE_MINUTES
    payload = {
        "sub": str(subject),
        "iat": now,
        "exp": now + timedelta(minutes=minutes)
    }

    return jwt.encode(payload, settings.JWT_SECRET.get_secret_value(), algorithm=settings.JWT_ALGORITHM)

def decode_access_token(token: str) -> dict[str, Any]:
    """Returns the token's payload, or raises TokenError."""
    try:
        return jwt.decode(
            token,
            settings.JWT_SECRET.get_secret_value(),
            algorithms=[settings.JWT_ALGORITHM],
            options={"require": ["sub", "exp", "iat"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise TokenError("Token has expired") from exc
    except jwt.InvalidTokenError as exc:
        raise TokenError("Invalid token") from exc


# ---------- Admin token (for /admin/* endpoints) ----------

def verify_admin_token(given_token: str | None) -> bool:
    if not given_token:
        return False
    return secrets.compare_digest(
        given_token.encode("utf-8"),
        settings.ADMIN_TOKEN.get_secret_value().encode("utf-8"),
    )