"""Slows down password guessing, limits how much anybody can ask for, and spaces out what one user can add.

Counts live in memory, which suits a single server process.
"""

import math
import threading
import time
from collections import defaultdict, deque
from collections.abc import Iterator
from contextlib import contextmanager

from app.core.errors import TooManyAttempts


def in_words(seconds: int) -> str:
    if seconds < 60:
        return f"{seconds} {'second' if seconds == 1 else 'seconds'}"
    minutes = math.ceil(seconds / 60)
    if minutes <= 90:
        return f"{minutes} {'minute' if minutes == 1 else 'minutes'}"
    return f"{math.ceil(minutes / 60)} hours"


class RateLimiter:
    """At most so many of something within a while, for each key. A key is a user, an address or both."""

    MANY_KEYS = 10_000  # from here on, forget those that have nothing recent

    def __init__(self, most: int, window_seconds: int, what: str = "requests"):
        self.most = most
        self.window = window_seconds
        self.what = what
        self._times: dict[str, deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def _recent(self, key: str) -> deque[float]:
        times = self._times[key]
        while times and times[0] <= time.monotonic() - self.window:
            times.popleft()
        return times

    def _forget_old(self) -> None:
        if len(self._times) > self.MANY_KEYS:
            for key in list(self._times):
                if not self._recent(key):
                    del self._times[key]

    def _check(self, key: str, most: int) -> None:
        times = self._recent(key)
        if len(times) >= most:
            wait = max(1, math.ceil(times[0] + self.window - time.monotonic()))
            raise TooManyAttempts(f"Too many {self.what}. Try again in {in_words(wait)}.", retry_after=wait)
        if not times:
            del self._times[key]

    def check(self, key: str) -> None:
        """Refuse if the limit is used up. Counts nothing."""
        with self._lock:
            self._check(key, self.most)

    def record(self, key: str) -> int:
        """Count one, and say how many are left."""
        with self._lock:
            self._forget_old()
            times = self._recent(key)
            times.append(time.monotonic())
            return max(0, self.most - len(times))

    def take(self, key: str, most: int | None = None) -> None:
        """Count one, or refuse if the limit is used up."""
        with self._lock:
            self._check(key, self.most if most is None else most)
            self._forget_old()
            self._times[key].append(time.monotonic())

    def reset(self, key: str | None = None) -> None:
        with self._lock:
            if key is None:
                self._times.clear()
            else:
                self._times.pop(key, None)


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

QUARTER_HOUR = 15 * 60
# Wrong passwords: for one account from one address, for one address, and for one account from everywhere. The last one
# is generous, so that a stranger can't easily lock somebody out of their own account.
login_limiter = RateLimiter(5, QUARTER_HOUR, "wrong passwords")
address_limiter = RateLimiter(20, QUARTER_HOUR, "wrong passwords")
account_limiter = RateLimiter(50, QUARTER_HOUR, "wrong passwords")
sign_up_limiter = RateLimiter(10, 60 * 60, "new accounts")
username_limiter = RateLimiter(30, 60, "checks")
# Each try to find somebody by username or email says whether they use Kosh
member_search_limiter = RateLimiter(20, 60 * 60, "searches for people")
# Emails that one user causes, and that one person receives, whoever sends them
invite_limiter = RateLimiter(10, 24 * 60 * 60, "invites today")
inbox_limiter = RateLimiter(5, 24 * 60 * 60, "invites for this person today")
confirm_limiter = RateLimiter(5, 24 * 60 * 60, "emails to confirm this address today")
invite_link_limiter = RateLimiter(30, 60 * 60, "invite links")
# All requests. The numbers come from the settings.
user_limiter = RateLimiter(300, 60)
guest_limiter = RateLimiter(60, 60)

LIMITERS = (
    login_limiter,
    address_limiter,
    account_limiter,
    sign_up_limiter,
    username_limiter,
    member_search_limiter,
    invite_limiter,
    inbox_limiter,
    confirm_limiter,
    invite_link_limiter,
    user_limiter,
    guest_limiter,
)
