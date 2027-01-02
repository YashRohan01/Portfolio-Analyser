"""What every request passes first: a limit on how many come in, headers that keep answers private, and a record of
how long it took.

Written as plain ASGI, because it runs for every request.
"""

import ipaddress
import re
import secrets
from collections.abc import MutableMapping
from typing import Any

from fastapi import Request
from fastapi.responses import JSONResponse
from starlette.datastructures import Headers, MutableHeaders
from starlette.exceptions import HTTPException
from starlette.types import ASGIApp, Message, Receive, Scope, Send

from app.core import watching
from app.core.config import settings
from app.core.errors import TooManyAttempts
from app.core.security import TokenError, decode_access_token
from app.services.rate_limiter import guest_limiter, user_limiter, write_limiter

PRIVATE = {
    "Cache-Control": "no-store",  # nobody's money stays behind in a browser or a proxy
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
}
CHECKS = ("/health", "/ready", "/metrics")  # asked by machines, all the time
READS = ("GET", "HEAD")
REQUEST_ID = re.compile(r"[A-Za-z0-9-]{8,64}")


# The most bytes a request can have. Forms are small, and a file says more clearly in its own service what is wrong.
MB = 1024 * 1024
LARGEST = 1 * MB
LARGEST_FILES = {
    "/statements": 16 * MB,
    "/statements/look": 16 * MB,
    "/voice/transactions": 4 * MB,
    "/voice/investments": 4 * MB,
    "/chat/spoken": 4 * MB,
}
TOO_LARGE = "This is too much to send at once. Choose a smaller file, or save it in parts."


def network_of(address: str) -> str:
    """Who an address counts for. With IPv6 everybody gets at least 2^64 addresses, so those count as one."""
    try:
        found = ipaddress.ip_address(address)
    except ValueError:
        return address
    if found.version == 4:
        return address
    if found.ipv4_mapped:
        return str(found.ipv4_mapped)
    return str(ipaddress.ip_network((int(found), 64), strict=False))


def client_ip(request: Request) -> str:
    return _address(request.scope)


def _address(scope: Scope) -> str:
    return network_of(scope["client"][0]) if scope.get("client") else "unknown"


def _counted(receive: Receive, most: int) -> Receive:
    """Stops reading once there is more than that, also when the request doesn't say its size beforehand."""
    seen = 0

    async def read() -> Message:
        nonlocal seen
        message = await receive()
        seen += len(message.get("body", b""))
        if seen > most:
            raise HTTPException(413, TOO_LARGE)
        return message

    return read


def _count(scope: Scope, headers: Headers) -> tuple[int, int]:
    """Everyone who is signed in has their own limit. Everyone else shares a smaller one by address.
    Answers with the limit and how many are left."""
    scheme, _, token = headers.get("Authorization", "").partition(" ")
    try:
        user = decode_access_token(token)["sub"] if scheme.lower() == "bearer" else None
    except (TokenError, KeyError):
        user = None
    if user is None:
        most = settings.GUEST_REQUESTS_PER_MINUTE
        return most, guest_limiter.take(_address(scope), most)
    if scope["method"] not in READS:
        write_limiter.take(user, settings.WRITES_PER_MINUTE)
    most = settings.REQUESTS_PER_MINUTE
    return most, user_limiter.take(user, most)


def too_many(error: TooManyAttempts) -> JSONResponse:
    headers = {"Retry-After": str(error.retry_after)} if error.retry_after else None
    return JSONResponse({"detail": error.message}, status_code=error.status_code, headers=headers)


class Protection:
    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        headers = Headers(scope=scope)
        given = headers.get("X-Request-ID", "")
        request_id = given if REQUEST_ID.fullmatch(given) else secrets.token_hex(8)
        seen = watching.begin(request_id)
        extra: MutableMapping[str, str] = {**PRIVATE, "X-Request-ID": request_id}
        if settings.ENVIRONMENT == "prod":
            extra["Strict-Transport-Security"] = "max-age=31536000"
        is_check = scope["path"] in CHECKS
        status = 500

        async def answer(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
                sent = MutableHeaders(scope=message)
                for name, value in extra.items():
                    sent.setdefault(name, value)
                sent["Server-Timing"] = seen.as_header()
            await send(message)

        try:
            if not is_check and scope["method"] != "OPTIONS":
                try:
                    most, left = _count(scope, headers)
                except TooManyAttempts as error:
                    return await too_many(error)(scope, receive, answer)
                extra |= {"RateLimit-Limit": str(most), "RateLimit-Remaining": str(left)}
            largest = LARGEST_FILES.get(scope["path"], LARGEST)
            said = headers.get("Content-Length", "0")
            if not said.isdecimal() or int(said) > largest:
                return await JSONResponse({"detail": TOO_LARGE}, status_code=413)(scope, receive, answer)
            await self.app(scope, _counted(receive, largest), answer)
        finally:
            if not is_check:
                route: Any = scope.get("route")
                watching.end(seen, scope["method"], getattr(route, "path", "none"), status)
