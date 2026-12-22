"""Slows down password guessing, and spaces out what one user can add.

Counts live in memory, which suits a single server process.
"""

import math
import threading
import time
from collections import defaultdict, deque
from collections.abc import Iterator
from contextlib import contextmanager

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


class Throttle:
    """One action per user every few seconds."""

    def __init__(self, seconds: float, what: str):
        self.seconds = seconds
        self.what = what
        self._last: dict[int, float] = {}
        self._lock = threading.Lock()

    def take(self, user_id: int) -> float:
        """Use the user's turn, or refuse and say how long to wait."""
        with self._lock:
            now = time.monotonic()
            left = self._last.get(user_id, -math.inf) + self.seconds - now
            if left > 0:
                wait = math.ceil(left)
                raise TooManyAttempts(
                    f"You can {self.what} once every {self.seconds:g} seconds. "
                    f"Ready in {wait} {'second' if wait == 1 else 'seconds'}.",
                    retry_after=wait,
                )
            self._last[user_id] = now
            return now

    @contextmanager
    def turn(self, user_id: int) -> Iterator[None]:
        """Like take, but the turn is given back if nothing was saved, so a mistake can be fixed at once."""
        taken = self.take(user_id)
        try:
            yield
        except Exception:
            with self._lock:
                if self._last.get(user_id) == taken:
                    del self._last[user_id]
            raise

    def reset(self) -> None:
        with self._lock:
            self._last.clear()


class SharedLimit:
    """A number of requests a minute to one service for all users together, because they share one key."""

    WINDOW = 60

    def __init__(self) -> None:
        self._taken: deque[float] = deque()
        self._lock = threading.Lock()

    def _wait(self, requests: int, per_minute: int) -> int:
        now = time.monotonic()
        while self._taken and self._taken[0] <= now - self.WINDOW:
            self._taken.popleft()
        if len(self._taken) + requests <= per_minute:
            return 0
        return math.ceil(self._taken[0] + self.WINDOW - now) if self._taken else self.WINDOW

    def wait(self, requests: int, per_minute: int) -> int:
        """Seconds until there is room for this many, and 0 when there is."""
        with self._lock:
            return self._wait(requests, per_minute)

    def room(self, per_minute: int) -> int:
        """How many more requests fit right now."""
        with self._lock:
            self._wait(0, per_minute)
            return max(0, per_minute - len(self._taken))

    def take(self, per_minute: int) -> bool:
        """Use one request, if there is room."""
        with self._lock:
            if self._wait(1, per_minute):
                return False
            self._taken.append(time.monotonic())
            return True

    def reset(self) -> None:
        with self._lock:
            self._taken.clear()


ENTRY_SECONDS = 5

entry_throttle = Throttle(ENTRY_SECONDS, "add a transaction")
# Speaking has its own clock, so a spoken transaction can be saved as soon as it is checked
voice_throttle = Throttle(ENTRY_SECONDS, "speak a transaction")
login_limiter = RateLimiter(max_failures=5, window_seconds=15 * 60)
