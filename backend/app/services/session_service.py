"""Refresh tokens: issue, rotate and cancel.

Every refresh swaps the token for a new one. If a swapped token turns up again later, someone
has a copy, so every session of that user is cancelled.
"""

from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import NotAuthenticated
from app.core.security import hash_refresh_token, new_refresh_token
from app.models import RefreshTokens, Users

# Two browser tabs can refresh with the same token at the same moment. That isn't theft.
REUSE_GRACE = timedelta(seconds=20)


def issue(db: Session, user_id: int) -> str:
    token = new_refresh_token()
    db.add(
        RefreshTokens(
            user_id=user_id,
            token_hash=hash_refresh_token(token),
            expires_at=datetime.now(timezone.utc) + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS),
        )
    )
    db.commit()
    return token


def rotate(db: Session, token: str | None) -> tuple[Users, str]:
    """Swap a refresh token for a new one and return its user."""
    row = _find(db, token)
    now = datetime.now(timezone.utc)
    if row is None or row.expires_at <= now:
        raise NotAuthenticated("Please log in again")
    if row.revoked_at is not None and now - row.revoked_at > REUSE_GRACE:
        revoke_all(db, row.user_id)
        db.commit()
        raise NotAuthenticated("Please log in again")

    user = db.get(Users, row.user_id)
    if user is None or not user.is_active:
        raise NotAuthenticated("Please log in again")
    row.revoked_at = row.revoked_at or now
    return user, issue(db, user.id)


def revoke(db: Session, token: str | None) -> None:
    row = _find(db, token)
    if row is not None:
        # Backdated past the grace period, so a logged-out token stops working at once.
        row.revoked_at = datetime.now(timezone.utc) - REUSE_GRACE - timedelta(seconds=1)
        db.commit()


def revoke_all(db: Session, user_id: int) -> None:
    """Cancel every session of a user. The caller commits."""
    db.execute(
        update(RefreshTokens)
        .where(RefreshTokens.user_id == user_id)
        .values(revoked_at=datetime.now(timezone.utc) - REUSE_GRACE - timedelta(seconds=1))
    )


def _find(db: Session, token: str | None) -> RefreshTokens | None:
    if not token:
        return None
    return db.scalar(
        select(RefreshTokens).where(RefreshTokens.token_hash == hash_refresh_token(token)).with_for_update()
    )
