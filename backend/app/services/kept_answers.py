"""Answers that are kept for a while, so that opening a page again takes one trip to the database instead of thirty.

An answer is kept under the version of the user's data it was worked out from. Every change raises that version, in
the same transaction, so an old answer is never found again. One that read no spending is kept under a second version,
which an expense leaves as it is, so the portfolio stays ready while somebody writes down what they bought.

Prices are different: they belong to nobody. Saving new ones calls `prices_changed`, and because another program can
save some too, nothing is kept for longer than a few minutes.

They are kept in Redis when there is one, for all server processes together, and in this process otherwise.
"""

import hashlib
import threading
import time
from collections import OrderedDict

from app.core import shared
from app.core.config import settings

KEEP_SECONDS = 300
PREFIX = "kosh:answer:"
PRICES = "kosh:prices"


class Memory:
    """The newest answers, up to a number of bytes."""

    def __init__(self) -> None:
        self._items: OrderedDict[str, tuple[float, bytes]] = OrderedDict()
        self._size = 0
        self._lock = threading.Lock()

    def get(self, key: str) -> bytes | None:
        with self._lock:
            until, value = self._items.get(key, (0.0, None))
            if until < time.monotonic():
                return None
            self._items.move_to_end(key)
            return value

    def put(self, key: str, value: bytes) -> None:
        with self._lock:
            self._drop(key)
            self._items[key] = (time.monotonic() + KEEP_SECONDS, value)
            self._size += len(value)
            while self._size > settings.CACHE_MEGABYTES * 1_000_000:
                self._drop(next(iter(self._items)))

    def _drop(self, key: str) -> None:
        if (item := self._items.pop(key, None)) is not None:
            self._size -= len(item[1])

    def clear(self) -> None:
        with self._lock:
            self._items.clear()
            self._size = 0


_memory = Memory()
_prices_here = 0


def key_of(user_id: int, version: str, day: object, path: str) -> str:
    """Without the path itself: it can have a search in it."""
    return f"{PREFIX}{user_id}:{version}:{day}:{hashlib.sha256(path.encode()).hexdigest()[:32]}"


def find(*keys: str) -> tuple[bytes | None, str]:
    """The answer that is kept under one of these, and the state of the prices to keep a new one with."""
    answered, found = shared.ask(lambda redis: redis.mget(PRICES, *keys))
    prices = f"{_prices_here}"
    value = None
    if answered:
        prices, value = (found[0] or b"0").decode(), next(filter(None, found[1:]), None)
    elif not shared.is_used():
        value = next(filter(None, map(_memory.get, keys)), None)
    if value is None:
        return None, prices
    kept_with, _, body = value.partition(b"|")
    return (body if kept_with.decode() == prices else None), prices


def keep(key: str, body: bytes, prices: str) -> None:
    value = prices.encode() + b"|" + body
    if shared.is_used():
        shared.ask(lambda redis: redis.set(key, value, ex=KEEP_SECONDS))
    else:
        _memory.put(key, value)


def prices_changed() -> None:
    """New NAVs or share prices were saved, which can change the answers of everybody."""
    global _prices_here
    _prices_here += 1
    shared.ask(lambda redis: redis.incr(PRICES))


def forget() -> None:
    """For tests, which use the same ids again."""
    _memory.clear()
