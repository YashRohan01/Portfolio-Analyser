"""Logging in, with a password or with Google."""

from dataclasses import dataclass

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.clients.google_client import GoogleProfile
from app.core.errors import NotAllowed, NotAuthenticated
from app.core.security import verify_password
from app.models import Users
from app.services import email_service, user_service
from app.services.rate_limiter import account_limiter, address_limiter, login_limiter
from app.services.user_service import tries_left


@dataclass
class GoogleLogin:
    """Either the logged-in user, or the account that needs its password before linking."""

    user: Users | None = None
    needs_password_for: Users | None = None


def _check_password(user: Users | None, password: str, account: str, client_ip: str) -> Users:
    """`account` is what was typed, so an unknown email is limited exactly like a known one."""
    both = f"{client_ip}|{account}"
    limits = ((login_limiter, both), (address_limiter, client_ip), (account_limiter, account))
    for limiter, key in limits:
        limiter.check(key)
    if not verify_password(password, user.password_hash if user else None):
        left = min(limiter.record(key) for limiter, key in limits)
        raise NotAuthenticated(f"Wrong email or password. {tries_left(left)}")
    if not user.is_active:
        raise NotAuthenticated("This account is disabled")
    login_limiter.reset(both)
    account_limiter.reset(account)
    return user


def login_with_password(db: Session, email: str, password: str, client_ip: str) -> Users:
    email = email.strip().lower()
    user = _check_password(user_service.find_by_email(db, email), password, email, client_ip)
    if user.awaits_confirmation:
        if email_service.asks_to_confirm():
            user_service.send_confirmation(user)
            raise NotAllowed(f"Confirm your email first. We have just sent a new link to {user.email}.")
        user.awaits_confirmation = False
        db.commit()
    return user


def login_with_google(db: Session, profile: GoogleProfile) -> GoogleLogin:
    user = db.scalar(select(Users).where(Users.google_sub == profile.sub))
    if user is None:
        existing = user_service.find_by_email(db, profile.email)
        if existing is not None and not existing.awaits_confirmation:
            # Accounts from before emails were confirmed exist, so a matching email alone doesn't prove ownership.
            return GoogleLogin(needs_password_for=existing)
        user_service.check_may_join(profile.email)
        # Google has checked the address. A password that was waiting for that could be a stranger's, so it goes.
        user = existing or Users(email=profile.email.lower())
        user.google_sub, user.password_hash, user.awaits_confirmation = profile.sub, None, False
        user.first_name, user.last_name = profile.first_name, profile.last_name
        db.add(user)
        db.commit()
    if not user.is_active:
        raise NotAuthenticated("This account is disabled")
    return GoogleLogin(user=user)


def link_google(db: Session, public_id: str, google_sub: str, password: str, client_ip: str) -> Users:
    user = db.scalar(select(Users).where(Users.public_id == public_id))
    _check_password(user, password, f"link|{public_id}", client_ip)
    user.google_sub = google_sub
    db.commit()
    return user
