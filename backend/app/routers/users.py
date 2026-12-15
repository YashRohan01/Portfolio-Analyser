from fastapi import APIRouter, HTTPException
from core.security import hash_password, verify_password
from schemas.user import CreateUser, MakeUserInactive, ChangePassword, UserOut
from dependencies import CurrentUser, DbSession
from models.users import Users
from core.security import hash_password
from datetime import datetime, timezone

router = APIRouter(prefix='/users', tags=["Users"])

@router.get("/me", response_model=UserOut)
async def get_me(user: CurrentUser, db: DbSession):
    if user is None:
        raise HTTPException(401, detail="Authentication Failed")

    user_model = db.query(Users).filter(Users.id == user.id).first()

    return user_model

@router.post("/create-new-user")
async def create_user(create_user_request: CreateUser, db: DbSession):
    create_user_model = Users(
        email = create_user_request.email,
        password_hash = hash_password(create_user_request.password),
        first_name = create_user_request.first_name,
        last_name = create_user_request.last_name
    )

    db.add(create_user_model)
    db.commit()
    db.refresh(create_user_model)
    return {"message": "User Created Succesfully",
            "user_id": create_user_model.id
            }