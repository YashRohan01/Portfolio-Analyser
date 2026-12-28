"""The request that is being answered, for code far away from the router."""

from contextvars import ContextVar
from dataclasses import dataclass


@dataclass
class Asking:
    path: str = ""  # with its query
    takes_gzip: bool = False
    is_complete: bool = True  # False when an outside service didn't answer and something is missing
    uses_spending: bool = False  # True once it read something that an everyday expense changes


asking: ContextVar[Asking | None] = ContextVar("asking", default=None)


def something_is_missing() -> None:
    """What is worked out without it is shown, but not kept for the next time."""
    if (request := asking.get()) is not None:
        request.is_complete = False


def spending_is_used() -> None:
    if (request := asking.get()) is not None:
        request.uses_spending = True
