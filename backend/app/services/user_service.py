"""Creating accounts and changing them."""

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.errors import Conflict, NotAllowed, NotAuthenticated
from app.core.security import hash_password, verify_password
from app.models import Users
from app.schemas.user import CreateUser
from app.services import family_service, session_service
from app.services.rate_limiter import login_limiter


def find_by_email(db: Session, email: str) -> Users | None:
    return db.scalar(select(Users).where(func.lower(Users.email) == email.lower()))


def check_may_join(email: str) -> None:
    """Once Kosh is on the internet, only the people on the list can make an account."""
    if not settings.sign_up_open and email.strip().lower() not in settings.sign_up_emails:
        raise NotAllowed(
            "Kosh is only open to people on its list. Ask the person who runs it to add your email address."
        )


def create_user(db: Session, details: CreateUser) -> Users:
    if find_by_email(db, details.email):
        raise Conflict("An account with this email already exists")
    check_may_join(details.email)
    user = Users(
        email=details.email,
        password_hash=hash_password(details.password),
        first_name=details.first_name,
        last_name=details.last_name,
    )
    db.add(user)
    try:
        db.commit()
    except IntegrityError as exc:  # two sign-ups with the same email at the same moment
        db.rollback()
        raise Conflict("An account with this email already exists") from exc
    return user


def find_by_username_or_email(db: Session, text: str) -> Users | None:
    """Only a full match, so nobody can look through the users."""
    text = text.strip().lower()
    if "@" in text:
        return find_by_email(db, text)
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
