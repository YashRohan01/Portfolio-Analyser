"""Opens statement files in a process of their own, with a limit on its time and memory.

Anybody can upload a file, and a small one can be made to unpack into gigabytes or to keep a reader busy for hours. Here
that only ends the process that reads it. It also gets none of the server's settings, so a file that tricks one of the
libraries finds no password or key.
"""

import base64
import json
import os
import subprocess
import sys
import threading
from collections.abc import Iterator
from contextlib import contextmanager, suppress
from pathlib import Path

from pydantic import TypeAdapter

from app.core.errors import AppError, InvalidRequest, PasswordNeeded, TooManyAttempts
from app.services import statement_reader
from app.services.statement_reader import ReadStatement

BACKEND = Path(__file__).resolve().parents[2]
SECONDS = 80  # 200 full pages take about 40. nginx waits for 120
MEGABYTES = 768
AT_ONCE = 2  # in each server process, so that reading never takes all processor cores
PATIENCE = 20  # seconds to wait for a place

TOO_MUCH = "This file takes too long to read. Download the statement for a shorter period, or as Excel or CSV."
ONE_AT_A_TIME = "Kosh is still reading another statement of yours. Try again when it is done."
BUSY = "Kosh is reading many statements right now. Try again in a minute."

SHAPE = TypeAdapter(ReadStatement)
REFUSALS = {error.__name__: error for error in (InvalidRequest, PasswordNeeded)}

_places = threading.BoundedSemaphore(AT_ONCE)
_reading: set[int] = set()
_lock = threading.Lock()


@contextmanager
def _place(user_id: int) -> Iterator[None]:
    """One for each user, so that nobody can take them all."""
    with _lock:
        if user_id in _reading:
            raise TooManyAttempts(ONE_AT_A_TIME, retry_after=5)
        _reading.add(user_id)
    try:
        if not _places.acquire(timeout=PATIENCE):
            raise TooManyAttempts(BUSY, retry_after=60)
        try:
            yield
        finally:
            _places.release()
    finally:
        with _lock:
            _reading.discard(user_id)


def _environment() -> dict[str, str]:
    """Only what Python needs to start. SYSTEMROOT is for Windows."""
    kept = {name: os.environ[name] for name in ("PATH", "SYSTEMROOT", "LANG") if name in os.environ}
    return {**kept, "PYTHONPATH": str(BACKEND), "PYTHONIOENCODING": "utf-8"}


def read(user_id: int, content: bytes, password: str | None, is_card: bool | None = None) -> ReadStatement:
    """The same as `statement_reader.read`. Don't hold a database connection while this runs."""
    asked = {"content": base64.b64encode(content).decode(), "password": password, "is_card": is_card}
    with _place(user_id):
        try:
            done = subprocess.run(
                [sys.executable, "-m", "app.services.statement_process"],
                input=json.dumps(asked).encode(),
                stdout=subprocess.PIPE,
                stderr=subprocess.DEVNULL,  # what the libraries say about a file can have words of it
                timeout=SECONDS,
                env=_environment(),
                cwd=BACKEND,
            )
        except subprocess.TimeoutExpired as exc:
            raise InvalidRequest(TOO_MUCH) from exc
    if done.returncode:
        raise InvalidRequest(TOO_MUCH)
    return _answer(done.stdout)


def _answer(sent: bytes) -> ReadStatement:
    kind, _, body = sent.partition(b"\n")
    if kind == b"read":
        return SHAPE.validate_json(body)
    raise REFUSALS[kind.decode()](body.decode())


# ---------- In the other process ----------


def _limit() -> None:
    try:
        import resource
    except ImportError:  # Windows has no such limits. There the time limit alone has to do
        return
    size = MEGABYTES * 1024 * 1024
    resource.setrlimit(resource.RLIMIT_AS, (size, size))
    resource.setrlimit(resource.RLIMIT_CPU, (SECONDS, SECONDS))
    resource.setrlimit(resource.RLIMIT_CORE, (0, 0))  # a dump of the memory would have the statement in it
    # On a small server the memory can end before that limit. Then Linux stops this process, not the server
    with suppress(OSError):
        Path("/proc/self/oom_score_adj").write_text("1000")


def _main() -> None:
    answers, sys.stdout = sys.stdout.buffer, sys.stderr  # whatever a library prints isn't part of the answer
    _limit()
    asked = json.loads(sys.stdin.buffer.read())
    try:
        found = statement_reader.read(base64.b64decode(asked["content"]), asked["password"], asked["is_card"])
        answer = b"read\n" + SHAPE.dump_json(found)
    except AppError as error:
        answer = f"{type(error).__name__}\n{error.message}".encode()
    answers.write(answer)


if __name__ == "__main__":
    _main()
