"""Runs a job every few hours in a background thread while the server is up.

With several server processes, whoever comes first does it, and the others skip that turn.
"""

import logging
import threading
from collections.abc import Callable

from app.core import shared

log = logging.getLogger(__name__)

TURN = "kosh:scheduled-job"


class Scheduler:
    def __init__(self, job: Callable[[], None], every_seconds: float):
        self._job = job
        self._every = every_seconds
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._loop, name="daily-job", daemon=True)

    def start(self) -> None:
        self._thread.start()

    def stop(self) -> None:
        self._stop.set()

    def _is_ours(self) -> bool:
        # A little shorter than the pause, so that the next turn is free again when it comes
        pause = max(1, int(self._every * 0.9))
        answered, was_free = shared.ask(lambda redis: redis.set(TURN, "taken", nx=True, ex=pause))
        return bool(was_free) or not answered

    def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                if self._is_ours():
                    self._job()
            except Exception:  # keep going, the next run may work
                log.exception("The scheduled job failed")
            self._stop.wait(self._every)
