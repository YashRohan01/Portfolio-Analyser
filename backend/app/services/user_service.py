"""Creating accounts and changing them."""

import hashlib

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import Conflict, NotAllowed, NotAuthenticated
from app.core.security import TokenError, create_token, decode_token, hash_password, verify_password
from app.models import Users
from app.schemas.user import CreateUser
from app.services import email_service, family_service, session_service
from app.services.rate_limiter import confirm_limiter, login_limiter

CONFIRM_HOURS = 24


def find_by_email(db: Session, email: str) -> Users | None:
    return db.scalar(select(Users).where(func.lower(Users.email) == email.lower()))


def check_may_join(email: str) -> None:
    """Once Kosh is on the internet, only the people on the list can make an account."""
    if not settings.sign_up_open and email.strip().lower() not in settings.sign_up_emails:
        raise NotAllowed(
            "Kosh is only open to people on its list. Ask the person who runs it to add your email address."
        )


def create_user(db: Session, details: CreateUser) -> Users:
    user = find_by_email(db, details.email)
    if user and not user.awaits_confirmation:
        raise Conflict("An account with this email already exists")
    check_may_join(details.email)
    if not settings.password_sign_up:
        raise NotAllowed("New accounts can only be made with Google here. Press “Continue with Google”.")
    # One that nobody has confirmed doesn't belong to anybody, so it can't keep the owner of the address out
    user = user or Users(email=details.email)
    user.password_hash = hash_password(details.password)
    user.first_name, user.last_name = details.first_name, details.last_name
    user.awaits_confirmation = settings.email_enabled
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:  # two sign-ups with the same email at the same moment
        db.rollback()
        raise Conflict("An account with this email already exists") from exc
    if user.awaits_confirmation:
        send_confirmation(user)
    return user


def _password_mark(user: Users) -> str:
    """Ties a link to the password it was sent for: a link of the owner must not confirm somebody else's password."""
    return hashlib.sha256((user.password_hash or "").encode()).hexdigest()[:16]


def send_confirmation(user: Users) -> None:
    confirm_limiter.take(user.email)
    token = create_token("confirm_email", CONFIRM_HOURS * 60, sub=user.public_id, password=_password_mark(user))
    # After # the token stays in the browser: it never reaches a server's log or another site
    link = f"{settings.FRONTEND_URL.rstrip('/')}/confirm-email#{token}"
    email_service.send_confirmation(user.email, link, CONFIRM_HOURS)


def confirm_email(db: Session, token: str) -> None:
    ended = NotAuthenticated("This link no longer works. Log in to get a new one, or create the account again.")
    try:
        claims = decode_token(token, "confirm_email")
    except TokenError as exc:
        raise ended from exc
    user = db.scalar(select(Users).where(Users.public_id == claims["sub"]))
    if user is None or (user.awaits_confirmation and claims["password"] != _password_mark(user)):
        raise ended
    user.awaits_confirmation = False
    db.commit()


def find_by_username_or_email(db: Session, text: str) -> Users | None:
    """Only a full match, so nobody can look through the users."""
    text = text.strip().lower()
    if "@" in text:
        user = find_by_email(db, text)
        return None if user and user.awaits_confirmation else user
    return db.scalar(select(Users).where(Users.username == text))


def tries_left(left: int) -> str:
    if not left:
        return "That was the last try for now. Wait 15 minutes, then try again."
    return f"{left} {'try' if left == 1 else 'tries'} left."


def _confirm_password(user: Users, password: str | None) -> None:
    """Limited like the login, because somebody could be guessing in a browser that was left open."""
    if not user.has_password:
        return
    key = f"confirm|{user.id}"
    login_limiter.check(key)
    if not verify_password(password or "", user.password_hash):
        raise NotAuthenticated(f"The current password is wrong. {tries_left(login_limiter.record(key))}")
    login_limiter.reset(key)


def change_password(db: Session, user: Users, current: str | None, new: str) -> None:
    _confirm_password(user, current)
    user.password_hash = hash_password(new)
    session_service.revoke_all(db, user.id)
    db.commit()


def deactivate(db: Session, user: Users, password: str | None) -> None:
    """Disable the account. Its data is kept, but the family no longer sees it."""
    _confirm_password(user, password)
    user.is_active = False
    family_service.leave(db, user.id)
    session_service.revoke_all(db, user.id)
    db.commit()
