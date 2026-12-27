"""Which hosted model answers: Groq's first for the speech, NVIDIA's first for the details, and the others as backup.
Google's Gemini comes last in both.

A request that fails is tried again after 0.5 and then 1 second. When that doesn't help, the next company gets it, and
the one that failed is left alone for 30 seconds, then a minute, then two, up to 15 minutes, until it answers again.
"""

import logging
import random
import threading
import time
from collections.abc import Callable
from dataclasses import dataclass, field
from types import ModuleType

from pydantic import BaseModel, SecretStr

from app.clients import gemini_client, groq_client, nvidia_client
from app.clients.model_errors import UNAVAILABLE, UNCLEAR
from app.core.config import settings
from app.core.errors import SourceUnavailable, TooManyAttempts
from app.schemas.voice import Heard
from app.services.rate_limiter import SharedLimit

log = logging.getLogger(__name__)

TRIES = 3
FIRST_WAIT = 0.5
SECONDS = 10  # for all tries at one company, when another one can take over
LAST_SECONDS = 20  # when nobody else can
FIRST_REST = 30
LONGEST_REST = 15 * 60
REQUESTS_PER_RECORDING = 2  # one for the speech, one for the details
BUSY = "Many people are speaking right now. Try again in a minute, or type it instead."


class Rest:
    """How long a model that failed is left alone. It doubles each time."""

    def __init__(self) -> None:
        self._failures = 0
        self._until = 0.0
        self._lock = threading.Lock()

    @property
    def is_on(self) -> bool:
        return time.monotonic() < self._until

    def failed(self) -> None:
        with self._lock:
            if self.is_on:
                return  # several people spoke at once: that is one failure
            self._until = time.monotonic() + min(FIRST_REST * 2**self._failures, LONGEST_REST)
            self._failures += 1

    def worked(self) -> None:
        with self._lock:
            self._failures, self._until = 0, 0.0


@dataclass
class Company:
    client: ModuleType
    prefix: str  # of its settings
    limit: SharedLimit = field(default_factory=SharedLimit)
    rests: dict[str, Rest] = field(default_factory=lambda: {"transcribe": Rest(), "extract": Rest()})

    @property
    def has_key(self) -> bool:
        key: SecretStr = getattr(settings, f"{self.prefix}_API_KEY")
        return bool(key.get_secret_value())

    @property
    def per_minute(self) -> int:
        return getattr(settings, f"{self.prefix}_REQUESTS_PER_MINUTE")


NVIDIA = Company(nvidia_client, "NVIDIA")
GROQ = Company(groq_client, "GROQ")
GEMINI = Company(gemini_client, "GEMINI")
COMPANIES = [NVIDIA, GROQ, GEMINI]
ORDER = {"transcribe": [GROQ, NVIDIA, GEMINI], "extract": [NVIDIA, GROQ, GEMINI]}


def reset() -> None:
    for company in COMPANIES:
        company.limit.reset()
        for rest in company.rests.values():
            rest.worked()


def _usable() -> list[Company]:
    return [company for company in COMPANIES if company.has_key]


def names() -> list[str]:
    return [company.client.NAME for company in _usable()]


def refuse_when_busy() -> None:
    """Refuses when the companies together have no room for a whole recording, as each can do both steps."""
    rooms = {company.prefix: company.limit.room(company.per_minute) for company in _usable()}
    if sum(rooms.values()) < REQUESTS_PER_RECORDING:
        waits = [company.limit.wait(rooms[company.prefix] + 1, company.per_minute) for company in _usable()]
        raise TooManyAttempts(BUSY, retry_after=min(waits))


def _try(company: Company, call: Callable, seconds: float):
    """Tries again after a growing wait, for as long as there is time."""
    end = time.monotonic() + seconds
    for number in range(1, TRIES + 1):
        if not company.limit.take(company.per_minute):
            raise TooManyAttempts(BUSY, retry_after=company.limit.wait(1, company.per_minute))
        try:
            return call(timeout=end - time.monotonic())
        except SourceUnavailable as error:
            # A little chance keeps people who failed together from trying together
            wait = max(FIRST_WAIT * 2 ** (number - 1) * random.uniform(1, 1.25), error.wait or 0)
            if not error.can_retry or number == TRIES or time.monotonic() + wait + 1 > end:
                raise
        time.sleep(wait)


def _ask(step: str, *details, **options):
    usable = [company for company in ORDER[step] if company.has_key]
    # Someone who is resting is asked only when nobody else is left
    ready = [company for company in usable if not company.rests[step].is_on] or usable
    problem: Exception = SourceUnavailable(UNAVAILABLE)
    for company in ready:
        is_last = company is ready[-1]
        try:
            answer = _try(
                company,
                lambda timeout, client=company.client: getattr(client, step)(*details, timeout=timeout, **options),
                LAST_SECONDS if is_last else SECONDS,
            )
        except TooManyAttempts as error:
            problem = error
        except SourceUnavailable as error:
            problem = error
            if error.message != UNCLEAR:  # it did answer, only not usefully
                company.rests[step].failed()
        else:
            company.rests[step].worked()
            return answer
        if not is_last:
            log.warning("%s could not %s, so the next company is asked", company.client.NAME, step)
    raise problem


def transcribe(audio: bytes) -> str:
    return _ask("transcribe", audio)


def extract[Form: BaseModel](instructions: str, words: str, form: type[Form] = Heard) -> Form:
    return _ask("extract", instructions, words, form=form)
