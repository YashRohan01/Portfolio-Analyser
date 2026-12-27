"""What the clients of hosted AI models share: sending a request, and saying whether trying again can help."""

import logging
import math

import requests

from app.core.errors import SourceUnavailable

log = logging.getLogger(__name__)

UNAVAILABLE = "Speech is not available right now. Try again in a while, or type it instead."
UNCLEAR = "That could not be made out. Try again, or type it instead."
BUSY = (408, 429, 500, 502, 503, 504)


def no_answer(exc: Exception) -> SourceUnavailable:
    """It could not be reached, or took too long."""
    log.warning("An AI model did not answer: %s", type(exc).__name__)
    return SourceUnavailable(UNAVAILABLE, can_retry=True)


def refused(status: int, retry_after: str | None = None) -> SourceUnavailable:
    log.warning("An AI model refused the request: %s", status or "unknown reason")
    try:
        wait = float(retry_after or "")
    except ValueError:  # none, or a date
        wait = math.nan
    return SourceUnavailable(UNAVAILABLE, can_retry=status in BUSY, wait=wait if math.isfinite(wait) else None)


def odd_answer() -> SourceUnavailable:
    log.warning("An AI model did not answer in the agreed form")
    return SourceUnavailable(UNCLEAR)


def send(url: str, key: str, timeout: float, key_header: str | None = None, **content) -> requests.Response:
    headers = {key_header: key} if key_header else {"Authorization": f"Bearer {key}"}
    try:
        response = requests.post(url, headers=headers, timeout=timeout, **content)
    except requests.RequestException as exc:
        raise no_answer(exc) from exc
    if not response.ok:
        raise refused(response.status_code, response.headers.get("Retry-After"))
    return response
