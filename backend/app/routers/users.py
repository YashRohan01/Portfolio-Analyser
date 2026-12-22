from fastapi import APIRouter

from app.dependencies import CurrentUser, DbSession
from app.schemas.user import ChangePassword, CreateUser, MakeUserInactive, UserOut
from app.services import user_service

router = APIRouter(prefix="/users", tags=["Users"])


@router.post("/create-new-user", response_model=UserOut, status_code=201)
def create_user(details: CreateUser, db: DbSession):
    """Open by design: this is the sign-up form."""
    return user_service.create_user(db, details)


@router.get("/me", response_model=UserOut)
def get_me(user: CurrentUser):
    return user


@router.post("/me/password", status_code=204)
def change_password(details: ChangePassword, user: CurrentUser, db: DbSession):
    user_service.change_password(db, user, details.current_password, details.new_password)


@router.post("/me/deactivate", status_code=204)
def deactivate(details: MakeUserInactive, user: CurrentUser, db: DbSession):
    user_service.deactivate(db, user, details.password)
