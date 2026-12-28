"""Swaps public ids for the numbers of rows on the way in, and back on the way out."""

import re
from collections import defaultdict
from collections.abc import Callable, Iterable, Iterator
from typing import Any

from pydantic import BaseModel
from sqlalchemy import Select, event, select
from sqlalchemy.orm import Session

from app.core.errors import InvalidRequest, NotFound
from app.db.base import Base
from app.db.session import READ, SessionLocal
from app.models.public_id import HasPublicId
from app.schemas.ids import PublicId, RowId
from app.schemas.in_the_way import InTheWay

# Tables without a user_id: the column that leads to the row they belong to, and its table
BELONGS_TO = {
    "goal_links": ("goal_id", "goals"),
    "investment_entries": ("investment_id", "investments"),
    "sip_installments": ("sip_id", "sips"),
    "statement_lines": ("import_id", "statement_imports"),
}
# Where a session keeps the public ids it has seen, by table and number. They never change.
SEEN = "public_ids"
VALID = re.compile(r"[A-Za-z0-9_-]{1,40}")


def _ids_in(value: Any) -> Iterator[PublicId | RowId]:
    if isinstance(value, PublicId | RowId):
        yield value
    elif isinstance(value, BaseModel):
        yield from _ids_in(value.__dict__)
    elif isinstance(value, dict):
        for item in value.values():
            yield from _ids_in(item)
    elif isinstance(value, list | tuple):
        for item in value:
            yield from _ids_in(item)


def _by_table(ids: Iterable) -> dict[str, list]:
    result = defaultdict(list)
    for item in ids:
        result[item.table].append(item)
    return result


@event.listens_for(SessionLocal, "pending_to_persistent")
def _note_added(db: Session, row: Any) -> None:
    if isinstance(row, HasPublicId) and (public := row.__dict__.get("public_id")):
        db.info.setdefault(SEEN, {})[row.__tablename__, row.id] = public


@event.listens_for(SessionLocal, "loaded_as_persistent")
def _note_read(db: Session, row: Any) -> None:
    """A row that was read needn't be looked up again for its public id. Kept apart from those the request named."""
    if isinstance(row, HasPublicId) and READ in db.info and (public := row.__dict__.get("public_id")):
        db.info[READ][row.__tablename__, row.id] = public


def _owned(table_name: str, user_id: int) -> Select:
    """The public id and number of rows, only those of this user. Somebody else's look as if they don't exist."""
    table = Base.metadata.tables[table_name]
    query = select(table.c.public_id, table.c.id)
    if table_name in BELONGS_TO:
        column, parent_name = BELONGS_TO[table_name]
        parent = Base.metadata.tables[parent_name]
        return query.join(parent, parent.c.id == table.c[column]).where(parent.c.user_id == user_id)
    return query.where(table.c.user_id == user_id)


def to_numbers(db: Session, user_id: int, value: Any) -> Any:
    """The same value, with every public id in it swapped for the number of the user's row."""
    given = list(_ids_in(value))
    if any(isinstance(item, RowId) for item in given):
        raise InvalidRequest("An id is text, not a number")
    if not given:
        return value
    numbers: dict[tuple[str, str], int] = {}
    for table_name, ids in _by_table(given).items():
        table = Base.metadata.tables[table_name]
        wanted = {str(item) for item in ids if VALID.fullmatch(item)}
        for public, number in db.execute(_owned(table_name, user_id).where(table.c.public_id.in_(wanted))):
            numbers[table_name, public] = number
            db.info.setdefault(SEEN, {})[table_name, number] = public

    def number_of(item: PublicId) -> int:
        if (item.table, item) not in numbers:
            raise NotFound(f"{item.label} not found")
        return numbers[item.table, item]

    return _swap(value, number_of)


def _swap(value: Any, change: Callable[[PublicId], int]) -> Any:
    if isinstance(value, PublicId):
        return change(value)
    if isinstance(value, BaseModel):
        for name, inside in list(value.__dict__.items()):
            if any(True for _ in _ids_in(inside)):
                setattr(value, name, _swap(inside, change))
        return value
    if isinstance(value, dict):
        return {key: _swap(item, change) for key, item in value.items()}
    if isinstance(value, list | tuple):
        return type(value)(_swap(item, change) for item in value)
    return value


def still_there(db: Session, row: InTheWay | None) -> InTheWay | None:
    """Takes the refused change back, and gives the transaction behind it its public id. None when that is what the
    request itself tried to add or change, because then there is nothing else to look at."""
    db.rollback()
    if row is None or (row.id.table, int(row.id)) in db.info.get(SEEN, {}):
        return None
    fill_public(db, row)
    return row if row.id.public else None


def fill_public(db: Session, answer: Any) -> None:
    """Look up the public id of every row in an answer, with one query for each table. Rows that the request
    named or added need none."""
    known = db.info.get(READ, {}) | db.info.get(SEEN, {})
    missing = []
    for item in _ids_in(answer):
        if isinstance(item, RowId) and item.public is None:
            item.public = known.get((item.table, int(item)))
            if item.public is None:
                missing.append(item)
    for table_name, ids in _by_table(missing).items():
        table = Base.metadata.tables[table_name]
        found = db.execute(select(table.c.id, table.c.public_id).where(table.c.id.in_({int(item) for item in ids})))
        public = dict(found.all())
        for item in ids:
            item.public = public.get(int(item))
