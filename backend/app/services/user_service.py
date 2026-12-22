"""Creating accounts and changing them."""

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.errors import Conflict, NotAuthenticated
from app.core.security import hash_password, verify_password
from app.models import Users
from app.schemas.user import CreateUser
from app.services import session_service


def find_by_email(db: Session, email: str) -> Users | None:
    return db.scalar(select(Users).where(func.lower(Users.email) == email.lower()))


def create_user(db: Session, details: CreateUser) -> Users:
    if find_by_email(db, details.email):
        raise Conflict("An account with this email already exists")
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


def _confirm_password(user: Users, password: str | None) -> None:
    if user.has_password and not verify_password(password or "", user.password_hash):
        raise NotAuthenticated("The current password is wrong")


def change_password(db: Session, user: Users, current: str | None, new: str) -> None:
    _confirm_password(user, current)
    user.password_hash = hash_password(new)
    session_service.revoke_all(db, user.id)
    db.commit()


def deactivate(db: Session, user: Users, password: str | None) -> None:
    """Disable the account. Its data is kept."""
    _confirm_password(user, password)
    user.is_active = False
    session_service.revoke_all(db, user.id)
    db.commit()
