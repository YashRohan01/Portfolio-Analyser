"""Password hashing, signed tokens and the admin token check. No database, no requests."""

import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone
from typing import Any

import jwt
from pwdlib import PasswordHash

from app.core.config import settings

_password_hash = PasswordHash.recommended()

# Checked when the email is unknown, so a wrong email takes as long as a wrong password.
_DUMMY_HASH = _password_hash.hash(secrets.token_urlsafe(16))


class TokenError(Exception):
    """Raised when a token is invalid or expired."""


def hash_password(password: str) -> str:
    return _password_hash.hash(password)


def verify_password(password: str, hashed_password: str | None) -> bool:
    matches = _password_hash.verify(password, hashed_password or _DUMMY_HASH)
    return matches and hashed_password is not None


# ---------- Signed tokens ----------


def create_token(purpose: str, minutes: int, **claims: Any) -> str:
    """Sign a short-lived token that is only valid for one purpose."""
    now = datetime.now(timezone.utc)
    payload = {**claims, "purpose": purpose, "iat": now, "exp": now + timedelta(minutes=minutes)}
    return jwt.encode(payload, settings.JWT_SECRET.get_secret_value(), algorithm=settings.JWT_ALGORITHM)


def decode_token(token: str, purpose: str) -> dict[str, Any]:
    """Return the token's payload, or raise TokenError."""
    try:
        payload = jwt.decode(
            token,
            settings.JWT_SECRET.get_secret_value(),
            algorithms=[settings.JWT_ALGORITHM],
            options={"require": ["exp", "iat"]},
        )
    except jwt.ExpiredSignatureError as exc:
        raise TokenError("Token has expired") from exc
    except jwt.InvalidTokenError as exc:
        raise TokenError("Invalid token") from exc
    if payload.get("purpose") != purpose:
        raise TokenError("Token was issued for something else")
    return payload


def password_mark(password_hash: str | None) -> str:
    """Ties a token to the password of the moment, so that a new password ends it. Says nothing about the password."""
    key = settings.JWT_SECRET.get_secret_value().encode()
    return hmac.new(key, (password_hash or "").encode(), hashlib.sha256).hexdigest()[:16]


def create_access_token(subject: str, password_hash: str | None, expires_minutes: int | None = None) -> str:
    minutes = settings.ACCESS_TOKEN_EXPIRE_MINUTES if expires_minutes is None else expires_minutes
    return create_token("access", minutes, sub=subject, password=password_mark(password_hash))


def decode_access_token(token: str) -> dict[str, Any]:
    return decode_token(token, "access")


# ---------- Refresh tokens (random strings, stored only as hashes) ----------


def new_refresh_token() -> str:
    return secrets.token_urlsafe(48)


def hash_refresh_token(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# ---------- Admin token (for /admin/* endpoints) ----------


def verify_admin_token(given_token: str | None) -> bool:
    if not given_token:
        return False
    return secrets.compare_digest(
        given_token.encode("utf-8"),
        settings.ADMIN_TOKEN.get_secret_value().encode("utf-8"),
    )
