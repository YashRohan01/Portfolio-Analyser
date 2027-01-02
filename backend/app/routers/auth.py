"""Login, token refresh, logout and Google login.

These endpoints are open by design: they are how a user gets a token in the first place.
"""

from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Cookie, Depends, Request, Response
from fastapi.responses import RedirectResponse
from fastapi.security import OAuth2PasswordRequestForm

from app.clients import google_client
from app.clients.google_client import LoginAttempt
from app.core.config import settings
from app.core.errors import AppError, NotAllowed, NotAuthenticated, NotFound
from app.core.protection import client_ip
from app.core.security import TokenError, create_access_token, create_token, decode_token
from app.dependencies import DbSession
from app.models import Users
from app.schemas.auth import (
    AppGoogle,
    AppGoogleLink,
    AppGoogleOut,
    AppGoogleStart,
    AppLogin,
    AppSession,
    AppTokenOut,
    AuthConfigOut,
    ConfirmEmail,
    LinkGoogle,
    TokenOut,
)
from app.services import auth_service, session_service, user_service

router = APIRouter(prefix="/auth", tags=["Auth"])


def from_own_pages(request: Request) -> None:
    """For what sets or uses a cookie. Browsers say which site a request comes from, and another one could otherwise
    log somebody in to an account that isn't theirs, where they would write down their money for a stranger."""
    origin = request.headers.get("Origin")
    if origin is None:  # not a browser, or a page of the same site
        return
    ours = {*settings.CORS_ORIGINS, settings.FRONTEND_URL.rstrip("/")}
    if origin not in ours and urlsplit(origin).netloc != request.headers.get("Host"):
        raise NotAllowed("This request came from another website. Open Kosh itself and try again.")


OwnPagesOnly = Depends(from_own_pages)

REFRESH_COOKIE = "refresh_token"
ATTEMPT_COOKIE = "google_attempt"
LINK_COOKIE = "google_link"
GOOGLE_MINUTES = 10


def _set_cookie(response: Response, name: str, value: str, max_age: int) -> None:
    response.set_cookie(
        name,
        value,
        max_age=max_age,
        httponly=True,  # page scripts can't read it
        secure=settings.cookie_secure,
        samesite=settings.COOKIE_SAMESITE,
    )


def _set_refresh_cookie(response: Response, token: str) -> None:
    _set_cookie(response, REFRESH_COOKIE, token, settings.REFRESH_TOKEN_EXPIRE_DAYS * 24 * 3600)


@router.get("/config", response_model=AuthConfigOut)
def auth_config():
    return AuthConfigOut(
        google_enabled=settings.google_enabled,
        sign_up_open=settings.sign_up_open,
        password_sign_up=settings.password_sign_up,
    )


@router.post("/confirm-email", status_code=204)
def confirm_email(details: ConfirmEmail, db: DbSession):
    """The link in the email that a new account gets."""
    user_service.confirm_email(db, details.token)


@router.post("/login", response_model=TokenOut, dependencies=[OwnPagesOnly])
def login(form: Annotated[OAuth2PasswordRequestForm, Depends()], request: Request, response: Response, db: DbSession):
    user = auth_service.login_with_password(db, form.username, form.password, client_ip(request))
    _set_refresh_cookie(response, session_service.issue(db, user.id))
    return TokenOut(access_token=create_access_token(user.public_id, user.password_hash))


@router.post("/refresh", response_model=TokenOut, dependencies=[OwnPagesOnly])
def refresh(response: Response, db: DbSession, refresh_token: Annotated[str | None, Cookie()] = None):
    user, new_token = session_service.rotate(db, refresh_token)
    _set_refresh_cookie(response, new_token)
    return TokenOut(access_token=create_access_token(user.public_id, user.password_hash))


@router.post("/logout", status_code=204, dependencies=[OwnPagesOnly])
def logout(response: Response, db: DbSession, refresh_token: Annotated[str | None, Cookie()] = None):
    session_service.revoke(db, refresh_token)
    response.delete_cookie(REFRESH_COOKIE)


# ---------- The phone app ----------
# It has no cookie that its widgets could share, so it gets the refresh token itself. Nothing here reads a cookie.


def _app_session(db: DbSession, user: Users) -> AppTokenOut:
    return AppTokenOut(
        access_token=create_access_token(user.public_id, user.password_hash),
        refresh_token=session_service.issue(db, user.id),
    )


@router.post("/app/login", response_model=AppTokenOut)
def app_login(details: AppLogin, request: Request, db: DbSession):
    user = auth_service.login_with_password(db, details.email, details.password, client_ip(request))
    return _app_session(db, user)


@router.post("/app/refresh", response_model=AppTokenOut)
def app_refresh(session: AppSession, db: DbSession):
    user, new_token = session_service.rotate(db, session.refresh_token)
    return AppTokenOut(access_token=create_access_token(user.public_id, user.password_hash), refresh_token=new_token)


@router.post("/app/logout", status_code=204)
def app_logout(session: AppSession, db: DbSession):
    session_service.revoke(db, session.refresh_token)


# ---------- Google ----------


@router.get("/google/login")
def google_login():
    if not settings.google_enabled:
        raise NotFound("Google login is not set up")
    attempt = google_client.new_attempt()
    response = RedirectResponse(google_client.authorize_url(attempt), status_code=302)
    signed = create_token(
        "google_attempt", GOOGLE_MINUTES, state=attempt.state, nonce=attempt.nonce, verifier=attempt.verifier
    )
    _set_cookie(response, ATTEMPT_COOKIE, signed, GOOGLE_MINUTES * 60)
    return response


def _link_token(user: Users, google_sub: str) -> str:
    return create_token("google_link", GOOGLE_MINUTES, sub=user.public_id, google_sub=google_sub)


def _read_attempt(cookie: str | None, state: str | None) -> LoginAttempt:
    try:
        claims = decode_token(cookie or "", "google_attempt")
    except TokenError as exc:
        raise NotAuthenticated("The Google login took too long. Try again.") from exc
    if not state or claims["state"] != state:
        raise NotAuthenticated("The Google login did not start in this browser. Try again.")
    return LoginAttempt(claims["state"], claims["nonce"], claims["verifier"])


@router.get("/google/callback")
def google_callback(
    db: DbSession,
    code: str | None = None,
    state: str | None = None,
    google_attempt: Annotated[str | None, Cookie()] = None,
):
    """Google sends the browser here, so every outcome is a redirect back to the app."""
    try:
        attempt = _read_attempt(google_attempt, state)
        if not code:
            raise NotAuthenticated("The Google login was cancelled")
        profile = google_client.fetch_profile(code, attempt)
        result = auth_service.login_with_google(db, profile)
    except NotAllowed:
        response = RedirectResponse(f"{settings.FRONTEND_URL}/login?error=closed", status_code=302)
    except AppError:
        response = RedirectResponse(f"{settings.FRONTEND_URL}/login?error=google", status_code=302)
    else:
        if result.user is not None:
            response = RedirectResponse(settings.FRONTEND_URL, status_code=302)
            _set_refresh_cookie(response, session_service.issue(db, result.user.id))
        else:
            response = RedirectResponse(f"{settings.FRONTEND_URL}/link-google", status_code=302)
            link = _link_token(result.needs_password_for, profile.sub)
            _set_cookie(response, LINK_COOKIE, link, GOOGLE_MINUTES * 60)
    response.delete_cookie(ATTEMPT_COOKIE)
    return response


@router.post("/google/link", response_model=TokenOut, dependencies=[OwnPagesOnly])
def google_link_account(
    details: LinkGoogle,
    request: Request,
    response: Response,
    db: DbSession,
    google_link: Annotated[str | None, Cookie()] = None,
):
    """Connect Google to an existing password account, after checking that password."""
    user = _link(db, google_link or "", details.password, client_ip(request))
    _set_refresh_cookie(response, session_service.issue(db, user.id))
    response.delete_cookie(LINK_COOKIE)
    return TokenOut(access_token=create_access_token(user.public_id, user.password_hash))


def _link(db: DbSession, link_token: str, password: str, address: str) -> Users:
    try:
        claims = decode_token(link_token, "google_link")
    except TokenError as exc:
        raise NotAuthenticated("The Google login took too long. Start again.") from exc
    return auth_service.link_google(db, claims["sub"], claims["google_sub"], password, address)


# Google refuses its login page inside an app, so Android shows its own list of accounts and hands over a signed answer.


@router.get("/app/google", response_model=AppGoogleStart)
def app_google_start():
    if not settings.google_enabled:
        raise NotFound("Google login is not set up")
    nonce = google_client.new_attempt().nonce
    return AppGoogleStart(
        client_id=settings.GOOGLE_CLIENT_ID,
        nonce=nonce,
        attempt=create_token("google_app", GOOGLE_MINUTES, nonce=nonce),
    )


@router.post("/app/google", response_model=AppGoogleOut)
def app_google(answer: AppGoogle, db: DbSession):
    try:
        nonce = decode_token(answer.attempt, "google_app")["nonce"]
    except TokenError as exc:
        raise NotAuthenticated("The Google login took too long. Try again.") from exc
    profile = google_client.verify_id_token(answer.id_token, nonce)
    result = auth_service.login_with_google(db, profile)
    if result.user is None:
        return AppGoogleOut(link_token=_link_token(result.needs_password_for, profile.sub))
    return AppGoogleOut(session=_app_session(db, result.user))


@router.post("/app/google/link", response_model=AppTokenOut)
def app_google_link(details: AppGoogleLink, request: Request, db: DbSession):
    return _app_session(db, _link(db, details.link_token, details.password, client_ip(request)))
