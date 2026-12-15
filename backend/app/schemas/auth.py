from pydantic import BaseModel, Field

class LoginForm(BaseModel):
    email: str
    password: str