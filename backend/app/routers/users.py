from fastapi import APIRouter
from app.core.security import hash_password, verify_password

router = APIRouter(prefix='/users', tags=["Users"])

@ge