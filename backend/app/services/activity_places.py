"""Where an activity happened: the page of the fund, SIP, account or goal it changed, and the transaction on it.

What is gone by now leads to what it belonged to, if that is still there.
"""

from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from datetime import date

from sqlalchemy import func, literal, select, union_all
from sqlalchemy.orm import Session

from app.models import Activities, Stocks
from app.schemas.activity import Place
from app.schemas.ids import RowId


@dataclass(frozen=True)
class Touched:
    """The row an activity is about, as it was recorded."""

    table: str
    row: dict
    count: int  # how many like it were changed along with it


Live = Mapping[tuple[str, int], dict]

# Tables whose rows have a page of their own
OWN_PAGE = {
    "sips": "SIP",
    "investments": "ASSET",
    "goals": "GOAL",
    "accounts": "ACCOUNT",
    "statement_imports": "STATEMENT",
}
# Tables whose rows are all listed on one page
LISTED = {
    "loans": "LOANS",
    "loan_balances": "LOANS",
    "recurring_payments": "RECURRING",
    "payee_rules": "CATEGORIES",
    "categories": "CATEGORIES",
    "return_assumptions": "GOALS",
    "family_privacy": "FAMILY",
}
# Rows that belong to another one, and the column that names it
PART_OF = {
    "sip_installments": ("sips", "sip_id"),
    "investment_entries": ("investments", "investment_id"),
    "goal_links": ("goals", "goal_id"),
    "statement_lines": ("statement_imports", "import_id"),
    "account_entries": ("accounts", "account_id"),
}
DATED = {"transactions": "txn_date", "stock_transactions": "trade_date", "account_entries": "entry_date"}


def find(db: Session, user_id: int, touched: Mapping[int, Touched]) -> dict[int, Place]:
    """By the id of the activity. One that led nowhere, or to something that is gone, is left out."""
    live = _still_there(db, user_id, touched.values())
    now = {number: item.row | live.get(_key(item), {}) for number, item in touched.items()}
    symbols = _symbols(db, {row["stock_id"] for row in now.values() if row.get("stock_id")})
    places = {number: _place(item, now[number], live, symbols) for number, item in touched.items()}
    return {number: place for number, place in places.items() if place}


def _key(item: Touched) -> tuple[str, int]:
    return item.table, item.row.get("id")


def _parent(item: Touched) -> tuple[str, int] | None:
    if item.table not in PART_OF:
        return None
    table, column = PART_OF[item.table]
    return table, item.row.get(column)


def _still_there(db: Session, user_id: int, touched: Iterable[Touched]) -> Live:
    """The rows that can be opened as they are now, all in one question."""
    wanted: dict[str, set[int]] = {}
    for item in touched:
        for table, number in filter(None, (_key(item), _parent(item))):
            if number is not None and (table in OWN_PAGE or table in DATED):
                wanted.setdefault(table, set()).add(number)
    if not wanted:
        return {}
    questions = []
    for table, numbers in wanted.items():
        model = Activities.metadata.tables[table]
        questions.append(
            select(literal(table), model.c.id, func.to_jsonb(model.table_valued())).where(
                model.c.user_id == user_id, model.c.id.in_(numbers)
            )
        )
    return {(table, number): row for table, number, row in db.execute(union_all(*questions))}


def _symbols(db: Session, stocks: set[int]) -> dict[int, str]:
    if not stocks:
        return {}
    return dict(db.execute(select(Stocks.id, Stocks.symbol).where(Stocks.id.in_(stocks))).all())


def _ref(table: str, row: dict) -> RowId:
    ref = RowId.of(table, row["id"])
    ref.public = row["public_id"]
    return ref


def _place(item: Touched, row: dict, live: Live, symbols: dict[int, str]) -> Place | None:
    table = item.table
    if table in LISTED:
        return Place(page=LISTED[table])
    is_live = _key(item) in live
    if is_live and table in OWN_PAGE:
        return Place(page=OWN_PAGE[table], ref=_ref(table, row))
    # One transaction is shown on its page. Several, or one that is gone, have only the page
    shown = {}
    if table in DATED and is_live and item.count == 1:
        shown = {"show": _ref(table, row), "on": date.fromisoformat(row[DATED[table]])}
    if row.get("scheme_code"):
        return Place(page="FUND", ref=str(row["scheme_code"]), **shown)
    if row.get("stock_id") in symbols:
        return Place(page="STOCK", ref=symbols[row["stock_id"]], **shown)
    if table == "account_entries" and (shown or item.count > 1):
        return Place(page="PAYMENTS", **shown)
    parent = _parent(item)
    if parent in live:
        return Place(page=OWN_PAGE[parent[0]], ref=_ref(parent[0], live[parent]))
    return None
