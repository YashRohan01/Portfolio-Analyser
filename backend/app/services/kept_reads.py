"""What was read and worked out for one user, shared by the requests that a page makes at the same time.

Opening a page asks five or more things, and most of them begin with the same rows: all purchases, all payments, all
deposits. The first one reads them, the others wait for it and use the same.

    @kept
    def movements(db: Session, user_id: int) -> list[AccountMovement]: ...

`@kept_assets` is for what doesn't depend on spending. It stays when an expense is added.

Only for functions that change nothing, and only what they answer for a GET request of the user themselves counts:
anything that changes data always reads for itself. Callers must not change what they get.
"""

import functools
import re
import threading
import time
from collections import OrderedDict
from collections.abc import Callable
from dataclasses import dataclass
from typing import Any

from sqlalchemy import event
from sqlalchemy.orm import ORMExecuteState, Session

from app.core.asking import asking, spending_is_used
from app.db.session import SessionLocal, engine
from app.models.data_versions import SPENDING_TABLES
from app.services import kept_answers
from app.utils.dates import today

READER = "reader"
MOST = 400  # answers of functions, for all users together. A user with a year of spending has 12, of 4 MB in all
KEEP_SECONDS = kept_answers.KEEP_SECONDS


@dataclass
class Reader:
    """Who is reading, and which version of their data."""

    user_id: int
    version: int
    assets_version: int
    prices: str  # which state of the prices
    is_only_reading: bool = True


_items: OrderedDict[tuple, tuple[float, Any]] = OrderedDict()
_lock = threading.Lock()
_busy: dict[tuple, threading.Lock] = {}


def begin(db: Session, user_id: int, version: int, assets_version: int, prices: str) -> None:
    """From here on, this session reads for one user and changes nothing."""
    db.info[READER] = Reader(user_id, version, assets_version, prices)


def _stop(db: Session) -> None:
    if (reader := db.info.get(READER)) is not None:
        reader.is_only_reading = False


@event.listens_for(SessionLocal, "after_flush")
def _changed_rows(db: Session, _: Any) -> None:
    _stop(db)


@event.listens_for(SessionLocal, "do_orm_execute")
def _changed_directly(state: ORMExecuteState) -> None:
    if state.is_insert or state.is_update or state.is_delete:
        _stop(state.session)


_SPENDING = re.compile(rf"\b({'|'.join(SPENDING_TABLES)})\b")


@event.listens_for(engine, "before_cursor_execute")
def _note_spending(_c: Any, _cursor: Any, statement: str, *_: Any) -> None:
    if _SPENDING.search(statement):
        spending_is_used()


def _find(key: tuple) -> tuple[bool, Any]:
    with _lock:
        until, value = _items.get(key, (0.0, None))
        if until < time.monotonic():
            return False, None
        _items.move_to_end(key)
        return True, value


def _keep(key: tuple, value: Any) -> None:
    with _lock:
        _items[key] = (time.monotonic() + KEEP_SECONDS, value)
        _items.move_to_end(key)
        while len(_items) > MOST:
            _items.popitem(last=False)


def _on_its_own(db: Session, load: Callable, user_id: int) -> Any:
    """Read in a session of its own, so the rows belong to no request once they are here. It uses the same
    connection, so that costs no trip."""
    with SessionLocal(bind=db.connection(), expire_on_commit=False, info=dict(db.info)) as own:
        value = load(own, user_id)
        own.expunge_all()
        return value


def _keeper[Value](load: Callable[[Session, int], Value], version_of: Callable[[Reader], int]) -> Callable[..., Value]:
    name = f"{load.__module__}.{load.__qualname__}"

    @functools.wraps(load)
    def read(db: Session, user_id: int, *more: Any) -> Value:
        reader: Reader | None = db.info.get(READER)
        if reader is None or reader.user_id != user_id or not reader.is_only_reading or any(more):
            return load(db, user_id, *more)
        key = (name, user_id, version_of(reader), today(), reader.prices)
        found, value = _find(key)
        if found:
            return value
        # Before waiting for a turn. Otherwise whoever has the turn could wait for a connection, while those who have
        # all the connections wait for the turn.
        db.connection()
        with _lock:
            turn = _busy.setdefault(key, threading.Lock())
        try:
            with turn:
                found, value = _find(key)
                if not found:
                    value = _on_its_own(db, load, user_id)
                    request = asking.get()
                    if reader.is_only_reading and (request is None or request.is_complete):
                        _keep(key, value)
                return value
        finally:
            with _lock:
                _busy.pop(key, None)

    return read


def for_everybody[Key, Value](
    db: Session, name: str, keys: set[Key], load: Callable[[set[Key]], dict[Key, Value]]
) -> dict:
    """Prices, which are the same for all users. Callers must not change what they get."""
    reader: Reader | None = db.info.get(READER)
    if reader is None or not reader.is_only_reading:
        return load(keys)
    values = {}
    for key in keys:
        found, value = _find((name, key, reader.prices))
        if found:
            values[key] = value
    fresh = load(keys - values.keys())
    for key, value in fresh.items():
        _keep((name, key, reader.prices), value)
    return values | fresh


def kept[Value](load: Callable[[Session, int], Value]) -> Callable[..., Value]:
    def version(reader: Reader) -> int:
        spending_is_used()  # also when it is found here, without a query
        return reader.version

    return _keeper(load, version)


def kept_assets[Value](load: Callable[[Session, int], Value]) -> Callable[..., Value]:
    return _keeper(load, lambda reader: reader.assets_version)


def forget() -> None:
    """For tests, which use the same ids again."""
    with _lock:
        _items.clear()
