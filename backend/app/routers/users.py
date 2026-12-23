from typing import Annotated

from fastapi import APIRouter, Query, Request

from app.core.protection import client_ip
from app.dependencies import CurrentUser, DbSession
from app.schemas.user import ChangePassword, CreateUser, MakeUserInactive, UsernameCheck, UsernameIn, UserOut
from app.services import user_service, username_service
from app.services.rate_limiter import sign_up_limiter, username_limiter

router = APIRouter(prefix="/users", tags=["Users"])


@router.post("/create-new-user", response_model=UserOut, status_code=201)
def create_user(details: CreateUser, request: Request, db: DbSession):
    """Open by design: this is the sign-up form."""
    sign_up_limiter.take(client_ip(request))
    return user_service.create_user(db, details)


@router.get("/me", response_model=UserOut)
def get_me(user: CurrentUser):
    return user


@router.get("/me/username/check", response_model=UsernameCheck)
def check_username(user: CurrentUser, db: DbSession, username: Annotated[str, Query(max_length=60)]):
    """Whether a username is free, while it is being typed."""
    username_limiter.take(user.public_id)
    return UsernameCheck(username=username_service.clean(username), problem=username_service.why_not(db, username))


@router.put("/me/username", response_model=UserOut)
def choose_username(details: UsernameIn, user: CurrentUser, db: DbSession):
    """Once, after the first login."""
    username_limiter.take(user.public_id)
    username_service.choose(db, user, details.username)
    return user


@router.post("/me/password", status_code=204)
def change_password(details: ChangePassword, user: CurrentUser, db: DbSession):
    user_service.change_password(db, user, details.current_password, details.new_password)


@router.post("/me/deactivate", status_code=204)
def deactivate(details: MakeUserInactive, user: CurrentUser, db: DbSession):
    user_service.deactivate(db, user, details.password)
