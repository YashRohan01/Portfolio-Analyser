"""Refresh tokens: issue, rotate and cancel.

Every refresh swaps the token for a new one. The old one stops working once the new one is used, not before: on a phone
the answer with the new one can get lost. If an old token turns up after that, someone has a copy, so every session of
that user is cancelled.
"""

from datetime import datetime, timedelta, timezone

from sqlalchemy import exists, or_, select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import NotAuthenticated
from app.core.security import hash_refresh_token, new_refresh_token
from app.models import RefreshTokens, Users

# Two browser tabs can refresh with the same token at the same moment. That isn't theft.
REUSE_GRACE = timedelta(seconds=20)


def issue(db: Session, user_id: int, parent_id: int | None = None) -> str:
    token = new_refresh_token()
    db.add(
        RefreshTokens(
            user_id=user_id,
            token_hash=hash_refresh_token(token),
            parent_id=parent_id,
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
    parent = db.get(RefreshTokens, row.parent_id, with_for_update=True) if row.parent_id else None
    is_first_use = not db.scalar(select(exists().where(RefreshTokens.parent_id == row.id)))
    # Two people hold a copy if the token was used up, or if its parent was used up by another one than this
    if _long_gone(row, now) or (parent is not None and is_first_use and _long_gone(parent, now)):
        revoke_all(db, row.user_id)
        db.commit()
        raise NotAuthenticated("Please log in again")

    user = db.get(Users, row.user_id)
    if user is None or not user.is_active:
        raise NotAuthenticated("Please log in again")
    if parent is not None:
        parent.revoked_at = parent.revoked_at or now  # its successor arrived
    return user, issue(db, user.id, parent_id=row.id)


def _long_gone(row: RefreshTokens, now: datetime) -> bool:
    return row.revoked_at is not None and now - row.revoked_at > REUSE_GRACE


def revoke(db: Session, token: str | None) -> None:
    """End this session, with the tokens before and after it that may still work."""
    row = _find(db, token)
    if row is None:
        return
    family = [RefreshTokens.id == row.id, RefreshTokens.parent_id == row.id]
    if row.parent_id:
        family += [RefreshTokens.id == row.parent_id, RefreshTokens.parent_id == row.parent_id]
    db.execute(update(RefreshTokens).where(or_(*family)).values(revoked_at=_past_grace()))
    db.commit()


def _past_grace() -> datetime:
    """Backdated past the grace period, so a logged-out token stops working at once."""
    return datetime.now(timezone.utc) - REUSE_GRACE - timedelta(seconds=1)


def revoke_all(db: Session, user_id: int) -> None:
    """Cancel every session of a user. The caller commits."""
    db.execute(update(RefreshTokens).where(RefreshTokens.user_id == user_id).values(revoked_at=_past_grace()))


def _find(db: Session, token: str | None) -> RefreshTokens | None:
    if not token:
        return None
    return db.scalar(
        select(RefreshTokens).where(RefreshTokens.token_hash == hash_refresh_token(token)).with_for_update()
    )
