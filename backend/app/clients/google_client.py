"""Talks to Google's OpenID Connect endpoints (authorization code flow with PKCE)."""

import base64
import hashlib
import secrets
from dataclasses import dataclass
from functools import lru_cache
from urllib.parse import urlencode

import jwt
import requests

from app.core.config import settings
from app.core.errors import NotAuthenticated, SourceUnavailable

AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
KEYS_URL = "https://www.googleapis.com/oauth2/v3/certs"
ISSUERS = ["https://accounts.google.com", "accounts.google.com"]


@dataclass(frozen=True)
class GoogleProfile:
    sub: str
    email: str
    first_name: str
    last_name: str


@dataclass(frozen=True)
class LoginAttempt:
    """Secrets that tie Google's answer to the browser that asked."""

    state: str
    nonce: str
    verifier: str


def new_attempt() -> LoginAttempt:
    return LoginAttempt(secrets.token_urlsafe(24), secrets.token_urlsafe(24), secrets.token_urlsafe(48))


def authorize_url(attempt: LoginAttempt) -> str:
    challenge = base64.urlsafe_b64encode(hashlib.sha256(attempt.verifier.encode()).digest()).rstrip(b"=").decode()
    return f"{AUTHORIZE_URL}?" + urlencode(
        {
            "client_id": settings.GOOGLE_CLIENT_ID,
            "redirect_uri": settings.GOOGLE_REDIRECT_URI,
            "response_type": "code",
            "scope": "openid email profile",
            "state": attempt.state,
            "nonce": attempt.nonce,
            "code_challenge": challenge,
            "code_challenge_method": "S256",
            "prompt": "select_account",
        }
    )


@lru_cache
def _signing_keys() -> jwt.PyJWKClient:
    return jwt.PyJWKClient(KEYS_URL)


def fetch_profile(code: str, attempt: LoginAttempt) -> GoogleProfile:
    """Swap the one-time code for the person's verified profile."""
    try:
        response = requests.post(
            TOKEN_URL,
            data={
                "code": code,
                "client_id": settings.GOOGLE_CLIENT_ID,
                "client_secret": settings.GOOGLE_CLIENT_SECRET.get_secret_value(),
                "redirect_uri": settings.GOOGLE_REDIRECT_URI,
                "grant_type": "authorization_code",
                "code_verifier": attempt.verifier,
            },
            timeout=15,
        )
    except requests.RequestException as exc:
        raise SourceUnavailable("Google did not answer. Try again.") from exc
    if not response.ok:
        raise NotAuthenticated("Google did not accept the login. Try again.")
    return verify_id_token(response.json().get("id_token", ""), attempt.nonce)


def verify_id_token(id_token: str, nonce: str) -> GoogleProfile:
    try:
        claims = jwt.decode(
            id_token,
            _signing_keys().get_signing_key_from_jwt(id_token).key,
            algorithms=["RS256"],
            audience=settings.GOOGLE_CLIENT_ID,
            issuer=ISSUERS,
            options={"require": ["exp", "iat", "sub", "aud", "iss"]},
        )
    except jwt.PyJWKClientConnectionError as exc:
        raise SourceUnavailable("Google did not answer. Try again.") from exc
    except jwt.PyJWTError as exc:
        raise NotAuthenticated("Google's answer could not be verified") from exc
    if not secrets.compare_digest(str(claims.get("nonce", "")), nonce):
        raise NotAuthenticated("Google's answer could not be verified")
    if not claims.get("email") or claims.get("email_verified") is not True:
        raise NotAuthenticated("Your Google email address is not verified")
    return GoogleProfile(
        sub=claims["sub"],
        email=claims["email"],
        first_name=claims.get("given_name", ""),
        last_name=claims.get("family_name", ""),
    )
