"""Slows down password guessing, limits how much anybody can ask for, and spaces out what one user can add.

With REDIS_URL set, all server processes count together. Without it the counts live in the memory of this process, which
suits a single one.
"""

import math
import secrets
import threading
import time
from collections import deque
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass

from app.core import shared
from app.core.errors import TooManyAttempts


def in_words(seconds: int) -> str:
    if seconds < 60:
        return f"{seconds} {'second' if seconds == 1 else 'seconds'}"
    minutes = math.ceil(seconds / 60)
    if minutes <= 90:
        return f"{minutes} {'minute' if minutes == 1 else 'minutes'}"
    return f"{math.ceil(minutes / 60)} hours"


@dataclass(frozen=True)
class Tally:
    count: int  # within the window, with this one if it was added
    wait: float  # seconds until there is room. 0 when there was
    mark: str = ""  # names what was added, to take it back


# Forgets what is older than the window, then adds one if there is room. In one step, so that two processes can't both
# take the last place. The clock is that of Redis, which all processes share.
SCRIPT = """
local clock = redis.call('TIME')
local now = clock[1] + clock[2] / 1000000
local window, most, wanted = tonumber(ARGV[1]), tonumber(ARGV[2]), tonumber(ARGV[3])
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - window)
local count = redis.call('ZCARD', KEYS[1])
if most >= 0 and count + wanted > most then
    local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')[2]
    return {count, tostring(oldest and (oldest + window - now) or window)}
end
if ARGV[4] ~= '' then
    redis.call('ZADD', KEYS[1], now, ARGV[4])
    redis.call('PEXPIRE', KEYS[1], math.ceil(window * 1000))
    count = count + 1
end
return {count, '0'}
"""


class Counter:
    """When something was done, for each key: a user, an address or both."""

    MANY_KEYS = 10_000  # from here on, forget those that have nothing recent
    _made = 0

    def __init__(self, window: float):
        Counter._made += 1  # the same number in every process, because they all start with the same code
        self.window = window
        self._prefix = f"kosh:limit:{Counter._made}:"
        self._times: dict[str, deque[tuple[float, str]]] = {}
        self._lock = threading.Lock()

    def tally(self, key: str, most: int | None = None, wanted: int = 1, add: bool = True) -> Tally:
        """Count one, if `wanted` more still fit into `most`."""
        mark = secrets.token_hex(6) if add else ""
        answered, found = shared.ask(
            lambda redis: redis.eval(
                SCRIPT, 1, self._prefix + key, self.window, -1 if most is None else most, wanted, mark
            )
        )
        if answered:
            return Tally(int(found[0]), float(found[1]), mark)
        with self._lock:
            return self._tally_here(key, most, wanted, mark)

    def _tally_here(self, key: str, most: int | None, wanted: int, mark: str) -> Tally:
        now = time.monotonic()
        times = self._recent(key, now)
        if most is not None and len(times) + wanted > most:
            return Tally(len(times), times[0][0] + self.window - now if times else self.window)
        if mark:
            if len(self._times) > self.MANY_KEYS:
                self._times = {name: kept for name in self._times if (kept := self._recent(name, now))}
            self._times.setdefault(key, times).append((now, mark))
        return Tally(len(times), 0, mark)

    def _recent(self, key: str, now: float) -> deque[tuple[float, str]]:
        times = self._times.get(key, deque())
        while times and times[0][0] <= now - self.window:
            times.popleft()
        return times

    def take_back(self, key: str, mark: str) -> None:
        shared.ask(lambda redis: redis.zrem(self._prefix + key, mark))
        with self._lock:
            self._times[key] = deque(item for item in self._times.get(key, ()) if item[1] != mark)

    def reset(self, key: str | None = None) -> None:
        if key is not None:
            shared.ask(lambda redis: redis.delete(self._prefix + key))
        with self._lock:
            if key is None:
                self._times.clear()
            else:
                self._times.pop(key, None)


class RateLimiter:
    """At most so many of something within a while, for each key."""

    def __init__(self, most: int, window_seconds: int, what: str = "requests"):
        self.most = most
        self.what = what
        self._counter = Counter(window_seconds)

    def _use(self, key: str, most: int, add: bool) -> int:
        found = self._counter.tally(key, most, add=add)
        if found.wait:
            wait = max(1, math.ceil(found.wait))
            raise TooManyAttempts(f"Too many {self.what}. Try again in {in_words(wait)}.", retry_after=wait)
        return max(0, most - found.count)

    def check(self, key: str) -> None:
        """Refuse if the limit is used up. Counts nothing."""
        self._use(key, self.most, add=False)

    def record(self, key: str) -> int:
        """Count one, and say how many are left."""
        return max(0, self.most - self._counter.tally(key).count)

    def take(self, key: str, most: int | None = None) -> int:
        """Count one and say how many are left, or refuse if the limit is used up."""
        return self._use(key, self.most if most is None else most, add=True)

    def reset(self, key: str | None = None) -> None:
        self._counter.reset(key)


class Throttle:
    """One action per user every few seconds."""

    def __init__(self, seconds: float, what: str):
        self.seconds = seconds
        self.what = what
        self._counter = Counter(seconds)

    def take(self, user_id: int) -> str:
        """Use the user's turn, or refuse and say how long to wait."""
        found = self._counter.tally(str(user_id), 1)
        if found.wait:
            wait = math.ceil(found.wait)
            raise TooManyAttempts(
                f"You can {self.what} once every {self.seconds:g} seconds. "
                f"Ready in {wait} {'second' if wait == 1 else 'seconds'}.",
                retry_after=wait,
            )
        return found.mark

    @contextmanager
    def turn(self, user_id: int) -> Iterator[None]:
        """Like take, but the turn is given back if nothing was saved, so a mistake can be fixed at once."""
        taken = self.take(user_id)
        try:
            yield
        except Exception:
            self._counter.take_back(str(user_id), taken)
            raise

    def reset(self) -> None:
        self._counter.reset()


class SharedLimit:
    """A number of requests a minute to one service for all users together, because they share one key."""

    WINDOW = 60
    KEY = "all"

    def __init__(self) -> None:
        self._counter = Counter(self.WINDOW)

    def wait(self, requests: int, per_minute: int) -> int:
        """Seconds until there is room for this many, and 0 when there is."""
        return math.ceil(self._counter.tally(self.KEY, per_minute, requests, add=False).wait)

    def room(self, per_minute: int) -> int:
        """How many more requests fit right now."""
        return max(0, per_minute - self._counter.tally(self.KEY, add=False).count)

    def take(self, per_minute: int) -> bool:
        """Use one request, if there is room."""
        return not self._counter.tally(self.KEY, per_minute).wait

    def reset(self) -> None:
        self._counter.reset()


ENTRY_SECONDS = 5

entry_throttle = Throttle(ENTRY_SECONDS, "add a transaction")
# Speaking has its own clock, so a spoken transaction can be saved as soon as it is checked
voice_throttle = Throttle(ENTRY_SECONDS, "speak a transaction")
chat_throttle = Throttle(2, "write to Kosh")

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
# Reading a statement takes the server longer than anything else. Each one is read twice: to find its
# account, and once the user has confirmed it.
statement_limiter = RateLimiter(100, 60 * 60, "statements")
# All requests, and those that change something. The numbers come from the settings.
user_limiter = RateLimiter(300, 60)
write_limiter = RateLimiter(120, 60, "changes")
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
    statement_limiter,
    user_limiter,
    write_limiter,
    guest_limiter,
)
