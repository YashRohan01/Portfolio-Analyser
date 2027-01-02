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


class AppGoogleStart(BaseModel):
    """What the phone needs to ask for a Google account. `attempt` comes back with Google's answer."""

    client_id: str
    nonce: str
    attempt: str


class AppGoogle(BaseModel):
    attempt: str = Field(max_length=2000)
    id_token: str = Field(max_length=8000)


class AppGoogleOut(BaseModel):
    """Either a session, or a link token: the email has an account, and its password has to be entered once."""

    session: AppTokenOut | None = None
    link_token: str | None = None


class AppGoogleLink(BaseModel):
    link_token: str = Field(max_length=2000)
    password: str = Field(min_length=1, max_length=128)


class AuthConfigOut(BaseModel):
    google_enabled: bool
    sign_up_open: bool
    password_sign_up: bool  # without it, new people can only join with Google


class ConfirmEmail(BaseModel):
    token: str = Field(max_length=2000)


class LinkGoogle(BaseModel):
    password: str = Field(min_length=1, max_length=128)
