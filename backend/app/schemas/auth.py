from pydantic import BaseModel, Field


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"


class AuthConfigOut(BaseModel):
    google_enabled: bool


class LinkGoogle(BaseModel):
    password: str = Field(min_length=1, max_length=128)
