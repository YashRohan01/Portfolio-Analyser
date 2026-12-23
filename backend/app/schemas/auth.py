from pydantic import BaseModel, Field


class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"


class AppTokenOut(TokenOut):
    """For the phone app, which keeps the refresh token in the phone's encrypted storage."""

    refresh_token: str


class AppLogin(BaseModel):
    email: str = Field(min_length=1, max_length=320)
    password: str = Field(min_length=1, max_length=128)


class AppSession(BaseModel):
    refresh_token: str = Field(min_length=1, max_length=200)


class AuthConfigOut(BaseModel):
    google_enabled: bool
    sign_up_open: bool


class LinkGoogle(BaseModel):
    password: str = Field(min_length=1, max_length=128)
