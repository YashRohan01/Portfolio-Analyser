"""How long requests take and how often they go to the database: in the log, and as numbers for Prometheus at /metrics.

Nothing here names a person or an amount. A path is written as its pattern, such as /accounts/{account_id}.
"""

import json
import logging
import os
import time
from collections.abc import Callable
from contextvars import ContextVar
from dataclasses import dataclass, field
from typing import Any

from prometheus_client import CollectorRegistry, Counter, Histogram, generate_latest, multiprocess
from sqlalchemy import Engine, event

from app.core.config import settings

log = logging.getLogger("kosh.requests")

SECONDS = Histogram(
    "kosh_request_seconds",
    "How long answers took",
    ["method", "path", "status"],
    buckets=(0.005, 0.01, 0.025, 0.05, 0.1, 0.2, 0.35, 0.5, 1, 2.5, 5, 10),
)
TRIPS = Histogram(
    "kosh_request_database_trips",
    "How often a request went to the database",
    ["method", "path"],
    buckets=(0, 1, 2, 4, 8, 16, 32, 64),
)
ANSWERS = Counter("kosh_kept_answers", "Answers that were found ready, or had to be worked out", ["found"])


_is_broken = False


def _count(step: Callable[[], None]) -> None:
    """Nobody's request may fail because its numbers can't be written down. The log says it once."""
    global _is_broken
    try:
        step()
    except Exception:
        if not _is_broken:
            log.exception("The numbers for /metrics can't be written down")
        _is_broken = True


def note_answer(was_kept: bool) -> None:
    _count(lambda: ANSWERS.labels("yes" if was_kept else "no").inc())


@dataclass
class Seen:
    """What happened during one request."""

    request_id: str
    start: float = field(default_factory=time.perf_counter)
    trips: int = 0
    in_database: float = 0.0  # seconds

    @property
    def ms(self) -> float:
        return (time.perf_counter() - self.start) * 1000

    def as_header(self) -> str:
        """Browsers show this beside the request, under Timing."""
        return f'app;dur={self.ms:.0f}, db;dur={self.in_database * 1000:.0f};desc="{self.trips} trips"'


current: ContextVar[Seen | None] = ContextVar("seen", default=None)


def begin(request_id: str) -> Seen:
    seen = Seen(request_id)
    current.set(seen)
    return seen


def end(seen: Seen, method: str, path: str, status: int) -> None:
    ms = seen.ms
    _count(lambda: SECONDS.labels(method, path, str(status)).observe(ms / 1000))
    _count(lambda: TRIPS.labels(method, path).observe(seen.trips))
    is_slow = ms > settings.SLOW_REQUEST_MS
    log.log(
        logging.WARNING if is_slow or status >= 500 else logging.INFO,
        "%s %s answered %s in %.0f ms, %s database trips%s",
        method,
        path,
        status,
        ms,
        seen.trips,
        " (slow)" if is_slow else "",
        extra={"facts": {"method": method, "path": path, "status": status, "ms": round(ms), "trips": seen.trips}},
    )


def watch(engine: Engine) -> None:
    """Count the trips of each request to this database."""

    @event.listens_for(engine, "before_cursor_execute")
    def _leave(connection: Any, *_: Any) -> None:
        connection.info["left_at"] = time.perf_counter()

    @event.listens_for(engine, "after_cursor_execute")
    def _back(connection: Any, *_: Any) -> None:
        if (seen := current.get()) is not None:
            seen.trips += 1
            seen.in_database += time.perf_counter() - connection.info["left_at"]


def numbers() -> bytes:
    """For Prometheus. With several processes, of all of them together."""
    if "PROMETHEUS_MULTIPROC_DIR" not in os.environ:
        return generate_latest()
    registry = CollectorRegistry()
    multiprocess.MultiProcessCollector(registry)
    return generate_latest(registry)


class OneLineOfJson(logging.Formatter):
    """What the logs of a hosting service can search and count."""

    def format(self, record: logging.LogRecord) -> str:
        seen = current.get()
        line = {
            "time": self.formatTime(record, "%Y-%m-%dT%H:%M:%S%z"),
            "severity": record.levelname,
            "logger": record.name,
            "message": record.getMessage(),
            **getattr(record, "facts", {}),
        }
        if seen is not None:
            line["request_id"] = seen.request_id
        if record.exc_info:
            line["error"] = self.formatException(record.exc_info)
        return json.dumps(line)


def set_up_logs() -> None:
    handler = logging.StreamHandler()
    if settings.ENVIRONMENT == "prod":
        handler.setFormatter(OneLineOfJson())
    else:
        handler.setFormatter(logging.Formatter("%(levelname)s:%(name)s:%(message)s"))
    logging.basicConfig(level=logging.INFO, handlers=[handler])
