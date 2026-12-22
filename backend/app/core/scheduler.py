"""Runs a job every few hours in a background thread while the server is up."""

import logging
import threading
from collections.abc import Callable

log = logging.getLogger(__name__)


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

    def _loop(self) -> None:
        while not self._stop.is_set():
            try:
                self._job()
            except Exception:  # keep going, the next run may work
                log.exception("The scheduled job failed")
            self._stop.wait(self._every)
