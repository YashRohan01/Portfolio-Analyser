"""Takes recorded changes back, in the opposite order, so every step leaves the database as it once was.

Rows are copied inside the database, so amounts keep all their digits.
"""

from collections.abc import Iterable, Iterator, Sequence
from contextlib import suppress
from dataclasses import dataclass, field
from itertools import groupby

from sqlalchemy import Row, text
from sqlalchemy.dialects.postgresql import array_agg
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session, aliased
from sqlalchemy.sql import func, select

from app.core.errors import Conflict, NotFound
from app.db.base import Base
from app.models import (
    Accounts,
    ActivityChanges,
    GoalLinks,
    Goals,
    InvestmentEntries,
    Investments,
    RecurringPayments,
    StatementImports,
    StatementLines,
    StockTransactions,
    Transactions,
)
from app.services import goal_service, holding_service, investment_service, recurring_service, stock_service

INSERT, UPDATE, DELETE = "INSERT", "UPDATE", "DELETE"
FOREIGN_KEY, UNIQUE = "23503", "23505"  # what Postgres calls these problems


def _links() -> list[tuple[str, str, str]]:
    """Every column that names a row of another table: (table, column, the other table)."""
    return [
        (table.name, key.parent.name, key.column.table.name)
        for table in Base.metadata.sorted_tables
        for key in table.foreign_keys
        if key.column.name == "id" and key.column.table.name != "users"
    ]


# Later activities that touched the same row, except when both only changed different columns of it. Then those that
# point at a row that was added, and those that deleted a row that was pointed at.
LATER = text("""
    WITH mine AS (SELECT * FROM activity_changes WHERE activity_id = ANY(:ids)),
    theirs AS (
        SELECT change.* FROM activities JOIN activity_changes AS change ON change.activity_id = activities.id
        WHERE activities.user_id = :user_id AND activities.id > :first
          AND activities.undone_by_id IS NULL AND activities.kind IN ('USER', 'APP')
    ),
    links AS (SELECT * FROM unnest(CAST(:tables AS text[]), CAST(:columns AS text[]), CAST(:others AS text[]))
              AS link (table_name, column_name, other))
    SELECT theirs.activity_id FROM mine JOIN theirs USING (table_name, row_key)
        WHERE theirs.activity_id > mine.activity_id
          AND NOT (mine.op = 'UPDATE' AND theirs.op = 'UPDATE'
                   AND NOT jsonb_exists_any(theirs.new, ARRAY(SELECT jsonb_object_keys(mine.new))))
    UNION
    SELECT theirs.activity_id FROM mine JOIN links ON links.other = mine.table_name
        JOIN theirs ON theirs.table_name = links.table_name AND theirs.new ->> links.column_name = mine.row_key
        WHERE mine.op = 'INSERT' AND theirs.activity_id > mine.activity_id
    UNION
    SELECT theirs.activity_id FROM mine JOIN links ON links.table_name = mine.table_name
        JOIN theirs ON theirs.table_name = links.other AND theirs.row_key = mine.old ->> links.column_name
        WHERE theirs.op = 'DELETE' AND theirs.activity_id > mine.activity_id
""")


def builds_on(db: Session, user_id: int, activity_ids: Iterable[int]) -> set[int]:
    """The later activities that can't stay when these are undone, and those that build on them in turn."""
    tables, columns, others = map(list, zip(*_links(), strict=True))
    known = set(activity_ids)
    given, new = set(known), set(known)
    while new:
        found = db.scalars(
            LATER,
            {
                "ids": list(new),
                "first": min(new),
                "user_id": user_id,
                "tables": tables,
                "columns": columns,
                "others": others,
            },
        )
        new = set(found) - known
        known |= new
    return known - given


@dataclass
class _Step:
    """Changes in a row of the same kind, which one statement can take back."""

    table: str
    op: str
    columns: frozenset[str]
    ids: list[int] = field(default_factory=list)
    rows: set[str] = field(default_factory=set)


PLACES = {table.name: place for place, table in enumerate(Base.metadata.sorted_tables)}  # what others point at first


def _changes(db: Session, activity_ids: Sequence[int]) -> list[Row]:
    """The recorded changes, newest first, except where a deleted row took others with it.

    The database writes those down after the row they pointed at, so that one has to come back before them. Rows that
    were deleted one after the other can come back in any order that respects who points at whom.
    """
    kept = func.coalesce(ActivityChanges.new, ActivityChanges.old)
    columns = select(array_agg(func.jsonb_object_keys(kept).column_valued("name"))).correlate(ActivityChanges)
    only_empties = (ActivityChanges.op == UPDATE) & (func.jsonb_strip_nulls(ActivityChanges.new) == text("'{}'::jsonb"))
    found = db.execute(
        select(
            ActivityChanges.id,
            ActivityChanges.table_name,
            ActivityChanges.op,
            ActivityChanges.row_key,
            columns.scalar_subquery().label("columns"),
            ((ActivityChanges.op == DELETE) | only_empties).label("is_removal"),
        )
        .where(ActivityChanges.activity_id.in_(activity_ids))
        .order_by(ActivityChanges.id.desc())
    )
    result = []
    for is_removal, together in groupby(found, key=lambda change: change.is_removal):
        if is_removal:
            together = sorted(together, key=lambda change: (change.op == UPDATE, PLACES[change.table_name]))
        result += together
    return result


def _steps(db: Session, activity_ids: Sequence[int]) -> Iterator[_Step]:
    step = None
    for change in _changes(db, activity_ids):
        # A column that the app doesn't have any more has nothing to go back to
        columns = frozenset(change.columns) & frozenset(Base.metadata.tables[change.table_name].columns.keys())
        same = (change.table_name, change.op, columns)
        if step is None or (step.table, step.op, step.columns) != same or change.row_key in step.rows:
            if step:
                yield step
            step = _Step(*same)
        step.ids.append(change.id)
        step.rows.add(change.row_key)
    if step:
        yield step


def _take_back(db: Session, step: _Step) -> None:
    """Names come from the app's own tables, never from a request."""
    table = f'"{step.table}"'
    keys = [column.name for column in Base.metadata.tables[step.table].primary_key]
    is_it = " AND ".join(f'{table}."{key}" = kept."{key}"' for key in keys)
    names = sorted(step.columns)
    listed = ", ".join(f'"{name}"' for name in names)
    values = ", ".join(f'kept."{name}"' for name in names)
    known = "new" if step.op == INSERT else "old"
    source = f"activity_changes AS change, jsonb_populate_record(NULL::{table}, change.{known}) AS kept"
    chosen = "change.id = ANY(:ids)"
    if step.op == INSERT:
        sql = f"DELETE FROM {table} USING {source} WHERE {chosen} AND {is_it}"
    elif step.op == DELETE:
        sql = f"INSERT INTO {table} ({listed}) SELECT {values} FROM {source} WHERE {chosen}"
    else:
        sql = (
            f"UPDATE {table} SET ({listed}) = ROW({values}) FROM {source} "
            f"WHERE {chosen} AND {is_it} AND to_jsonb({table}) @> change.new"
        )
    changed = db.execute(text(sql), {"ids": step.ids}).rowcount
    if step.op == UPDATE and changed != len(step.ids):
        raise Conflict("Something here was changed again since, so it can't go back to how it was.")


def replay_backwards(db: Session, user_id: int, activity_ids: Sequence[int]) -> None:
    """Takes back everything these activities changed. The caller commits, or rolls back after a Conflict."""
    db.flush()
    try:
        for step in _steps(db, activity_ids):
            _take_back(db, step)
    except IntegrityError as exc:
        if exc.orig.pgcode == FOREIGN_KEY:
            raise Conflict("Something that was added since still uses this. Delete that first.") from exc
        if exc.orig.pgcode == UNIQUE:
            raise Conflict("There is something with the same name or date now, so this can't come back.") from exc
        raise
    db.expire_all()
    _settle(db, user_id, activity_ids)


def _values(db: Session, activity_ids: Sequence[int], table: str, column: str) -> set[int]:
    """What a column was before and after, in the rows of this table that were changed."""
    mine = (ActivityChanges.activity_id.in_(activity_ids), ActivityChanges.table_name == table)
    found = set()
    for side in (ActivityChanges.old, ActivityChanges.new):
        found |= set(db.scalars(select(side[column].astext).where(*mine).distinct()))
    return {int(value) for value in found if value is not None}


def _settle(db: Session, user_id: int, activity_ids: Sequence[int]) -> None:
    """Work out again what follows from the rows, and refuse what a form would refuse too."""
    for scheme_code in _values(db, activity_ids, Transactions.__tablename__, "scheme_code"):
        holding_service.rebuild(db, user_id, scheme_code)
    for stock_id in _values(db, activity_ids, StockTransactions.__tablename__, "stock_id"):
        stock_service.check_sales(db, user_id, stock_id)
    investments = _values(db, activity_ids, Investments.__tablename__, "id")
    for investment_id in investments | _values(db, activity_ids, InvestmentEntries.__tablename__, "investment_id"):
        with suppress(NotFound):  # it was added by what is undone now
            investment_service.check(db, user_id, investment_id)
    if any(_values(db, activity_ids, table.__tablename__, "id") for table in (RecurringPayments, InvestmentEntries)):
        recurring_service.check(db, user_id)
    if any(_values(db, activity_ids, table.__tablename__, "id") for table in (Goals, GoalLinks)):
        goal_service.check(db, user_id)
    if _values(db, activity_ids, Accounts.__tablename__, "id"):
        _refuse_twins(db, user_id)
    if statements := _values(db, activity_ids, StatementImports.__tablename__, "id"):
        _refuse_repeated(db, statements)


def _refuse_repeated(db: Session, statement_ids: set[int]) -> None:
    """A saved statement leaves out what another one added. Without that one, those days would be missing."""
    line, other, later = StatementLines, aliased(StatementLines), aliased(StatementImports)
    name = db.scalar(
        select(later.file_name)
        .join(line, line.import_id == later.id)
        .join(other, other.id == line.repeats_id)
        .join(StatementImports, StatementImports.id == other.import_id)
        .where(StatementImports.id.in_(statement_ids), StatementImports.status != "SAVED", later.status == "SAVED")
        .limit(1)
    )
    if name:
        raise Conflict(f"{name} covers some of the same days and counts on this statement. Undo that one too.")


def _refuse_twins(db: Session, user_id: int) -> None:
    name = func.lower(Accounts.name)
    same = select(func.min(Accounts.name)).where(Accounts.user_id == user_id).group_by(name).having(func.count() > 1)
    if found := db.scalar(same.limit(1)):
        raise Conflict(f"There would be two accounts called {found}. Rename one first.")
