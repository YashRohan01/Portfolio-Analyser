"""What every request passes first: a limit on how many come in, and headers that keep answers private."""

from collections.abc import Awaitable, Callable

from fastapi import Request, Response
from fastapi.responses import JSONResponse

from app.core.config import settings
from app.core.errors import TooManyAttempts
from app.core.security import TokenError, decode_access_token
from app.services.rate_limiter import guest_limiter, user_limiter

PRIVATE = {
    "Cache-Control": "no-store",  # nobody's money stays behind in a browser or a proxy
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
}


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"


def _count(request: Request) -> None:
    """Everyone who is signed in has their own limit. Everyone else shares a smaller one by address."""
    scheme, _, token = request.headers.get("Authorization", "").partition(" ")
    try:
        user = decode_access_token(token)["sub"] if scheme.lower() == "bearer" else None
    except (TokenError, KeyError):
        user = None
    if user is not None:
        user_limiter.take(user, settings.REQUESTS_PER_MINUTE)
    else:
        guest_limiter.take(client_ip(request), settings.GUEST_REQUESTS_PER_MINUTE)


def too_many(error: TooManyAttempts) -> JSONResponse:
    headers = {"Retry-After": str(error.retry_after)} if error.retry_after else None
    return JSONResponse({"detail": error.message}, status_code=error.status_code, headers=headers)


async def protect(request: Request, go_on: Callable[[Request], Awaitable[Response]]) -> Response:
    try:
        if request.url.path != "/health" and request.method != "OPTIONS":
            _count(request)
        response = await go_on(request)
    except TooManyAttempts as error:
        response = too_many(error)
    for name, value in PRIVATE.items():
        response.headers.setdefault(name, value)
    if settings.ENVIRONMENT == "prod":
        response.headers.setdefault("Strict-Transport-Security", "max-age=31536000")
    return response
