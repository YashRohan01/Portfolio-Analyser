from pydantic import BaseModel, Field
from datetime import datetime, timezone

class CreateUser(BaseModel):
    email: str
    password: str
    first_name: str
    last_name: str
    

class MakeUserInactive(BaseModel):
    password: str

class ChangePassword(BaseModel):
    current_password: str


class UserOut(BaseModel):
    id: int
    email: str
    first_name: str
    last_name: str
