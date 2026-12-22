"""Slows down password guessing. Counts live in memory, which suits a single server process."""

import threading
import time
from collections import defaultdict, deque

from app.core.errors import TooManyAttempts


class RateLimiter:
    def __init__(self, max_failures: int, window_seconds: int):
        self.max_failures = max_failures
        self.window = window_seconds
        self._failures: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def _recent(self, key: str) -> deque[float]:
        failures = self._failures[key]
        while failures and failures[0] <= time.monotonic() - self.window:
            failures.popleft()
        return failures

    def check(self, key: str) -> None:
        with self._lock:
            if len(self._recent(key)) >= self.max_failures:
                raise TooManyAttempts("Too many failed attempts. Try again in a few minutes.")
            if not self._failures[key]:
                del self._failures[key]

    def record_failure(self, key: str) -> None:
        with self._lock:
            self._recent(key).append(time.monotonic())

    def reset(self, key: str | None = None) -> None:
        with self._lock:
            if key is None:
                self._failures.clear()
            else:
                self._failures.pop(key, None)


login_limiter = RateLimiter(max_failures=5, window_seconds=15 * 60)
