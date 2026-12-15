from fastapi import APIRouter, HTTPException, Depends
from typing import Annotated
from fastapi.security import OAuth2PasswordRequestForm
from core.security import verify_password, hash_password
from schemas.auth import LoginForm
from dependencies import DbSession
from models.users import Users
from core.security import create_access_token

router = APIRouter(prefix='/auth', tags=['Auth'])

@router.post("/login")
async def login(login_form: Annotated[OAuth2PasswordRequestForm, Depends()], db: DbSession):
    user = db.query(Users).filter(Users.email == login_form.username).first()
    if user is None or not verify_password(login_form.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Authentication Failed (Invalid Email or password)")

    return {"access_token":create_access_token(user.id), "token_type": "bearer"}
