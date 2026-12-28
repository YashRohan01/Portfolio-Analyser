"""Redis: what all server processes know together. Kosh works without it, as long as there is only one process.

When Redis doesn't answer, each process goes on with its own memory instead of refusing requests, and asks again after
a few seconds.
"""

import logging
import time
from collections.abc import Callable

import redis

from app.core.config import settings

log = logging.getLogger(__name__)

ASK_AGAIN_SECONDS = 5
PATIENCE_SECONDS = 0.25  # it is meant to save time, so nobody waits for it

_client: redis.Redis | None = None
_away_until = 0.0


def is_used() -> bool:
    return bool(settings.REDIS_URL.get_secret_value())


def client() -> redis.Redis:
    global _client
    if _client is None:
        _client = redis.Redis.from_url(
            settings.REDIS_URL.get_secret_value(),
            socket_timeout=PATIENCE_SECONDS,
            socket_connect_timeout=PATIENCE_SECONDS,
        )
    return _client


def ask[Answer](question: Callable[[redis.Redis], Answer]) -> tuple[bool, Answer | None]:
    """Whether Redis answered, and what."""
    global _away_until
    if not is_used() or time.monotonic() < _away_until:
        return False, None
    try:
        return True, question(client())
    except redis.RedisError as error:
        _away_until = time.monotonic() + ASK_AGAIN_SECONDS
        log.warning("Redis doesn't answer, so each process counts for itself: %s", type(error).__name__)
        return False, None


def forget() -> None:
    """For tests: connect anew, with the settings as they are now."""
    global _client, _away_until
    _client, _away_until = None, 0.0
