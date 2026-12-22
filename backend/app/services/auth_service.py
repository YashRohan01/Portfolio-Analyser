"""Logging in, with a password or with Google."""

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.clients.google_client import GoogleProfile
from app.core.errors import NotAuthenticated
from app.core.security import verify_password
from app.models import Users
from app.services import user_service
from app.services.rate_limiter import login_limiter


@dataclass
class GoogleLogin:
    """Either the logged-in user, or the account that needs its password before linking."""

    user: Users | None = None
    needs_password_for: Users | None = None


def _check_password(user: Users | None, password: str, limiter_key: str) -> Users:
    login_limiter.check(limiter_key)
    if not verify_password(password, user.password_hash if user else None):
        login_limiter.record_failure(limiter_key)
        raise NotAuthenticated("Wrong email or password")
    if not user.is_active:
        raise NotAuthenticated("This account is disabled")
    login_limiter.reset(limiter_key)
    return user


def login_with_password(db: Session, email: str, password: str, client_ip: str) -> Users:
    email = email.strip().lower()
    return _check_password(user_service.find_by_email(db, email), password, f"{client_ip}|{email}")


def login_with_google(db: Session, profile: GoogleProfile) -> GoogleLogin:
    user = db.scalar(select(Users).where(Users.google_sub == profile.sub))
    if user is None:
        existing = user_service.find_by_email(db, profile.email)
        if existing is not None:
            # Emails aren't verified at sign-up, so a matching email alone doesn't prove ownership.
            return GoogleLogin(needs_password_for=existing)
        user = Users(
            email=profile.email.lower(),
            google_sub=profile.sub,
            first_name=profile.first_name,
            last_name=profile.last_name,
        )
        db.add(user)
        db.commit()
    if not user.is_active:
        raise NotAuthenticated("This account is disabled")
    return GoogleLogin(user=user)


def link_google(db: Session, user_id: int, google_sub: str, password: str, client_ip: str) -> Users:
    user = db.get(Users, user_id)
    _check_password(user, password, f"{client_ip}|link|{user_id}")
    user.google_sub = google_sub
    db.commit()
    return user
