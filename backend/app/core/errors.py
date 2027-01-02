"""Errors that services raise. main.py turns them into HTTP responses.

Services stay free of FastAPI, so they can also be used from scripts and jobs.
"""

from collections.abc import Iterator
from contextlib import contextmanager
from typing import TYPE_CHECKING

from app.core.asking import something_is_missing

if TYPE_CHECKING:
    from app.schemas.in_the_way import InTheWay


class AppError(Exception):
    status_code = 400

    def __init__(self, message: str):
        super().__init__(message)
        self.message = message


class InvalidRequest(AppError):
    status_code = 422


class NotAuthenticated(AppError):
    status_code = 401


class NotAllowed(AppError):
    status_code = 403


class NotFound(AppError):
    status_code = 404


class Conflict(AppError):
    status_code = 409

    def __init__(self, message: str, in_the_way: "InTheWay | None" = None):
        super().__init__(message)
        self.in_the_way = in_the_way  # the transaction that has to change first


class PasswordNeeded(AppError):
    """A file is locked: no password was given, or the wrong one."""

    status_code = 423


class TooManyAttempts(AppError):
    status_code = 429

    def __init__(self, message: str, retry_after: int | None = None):
        super().__init__(message)
        self.retry_after = retry_after  # seconds


class SourceUnavailable(AppError):
    """An outside service, such as mfapi.in, did not answer."""

    status_code = 503

    def __init__(self, message: str, can_retry: bool = False, wait: float | None = None):
        super().__init__(message)
        something_is_missing()
        self.can_retry = can_retry  # the same request may work in a moment
        self.wait = wait  # seconds the service asked for


@contextmanager
def about(name: str) -> Iterator[None]:
    """Says which one a problem is with, where several things are changed together."""
    try:
        yield
    except AppError as error:
        error.message = f"{name}: {error.message}"
        raise
