"""What an activity was, in words. They are written from the recorded rows, so they stay right after a row is gone.

For a new table, add a function to WORDS and the table to INVESTMENTS or MONEY. Until then it reads "Made a change".
"""

from collections import defaultdict
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, replace
from datetime import date
from decimal import Decimal

from sqlalchemy import func, select
from sqlalchemy.dialects.postgresql import distinct_on
from sqlalchemy.orm import Session

from app.calculations.schedule import describe as describe_schedule
from app.calculations.schedule import occurrence
from app.models import Activities, ActivityChanges, Mutual_Funds, Stocks, Users
from app.schemas.activity import Place
from app.services import activity_places, family_service
from app.services.activity_recorder import APP, PUT_BACK, UNDO
from app.services.investment_types import TYPES
from app.utils.money import rupees

INSERT, UPDATE, DELETE = "INSERT", "UPDATE", "DELETE"
TRADES = ("transactions", "stock_transactions")
HOLDING_DELETED = ("portfolio.delete_fund_holding", "portfolio.delete_stock_holding")

INVESTMENTS = (
    "transactions",
    "stock_transactions",
    "sips",
    "sip_installments",
    "investments",
    "investment_entries",
    "goals",
    "goal_links",
    "return_assumptions",
    "family_privacy",
)
MONEY = (
    "account_entries",
    "recurring_payments",
    "accounts",
    "statement_imports",
    "loans",
    "loan_balances",
    "payee_rules",
    "categories",
    "statement_lines",
)

# The table an activity is about when it changed several, the first that was changed. An endpoint's own comes before.
MOST_TELLING = (
    "goals",
    "sips",
    "statement_imports",
    "investments",
    "loans",
    "accounts",
    "recurring_payments",
    "sip_installments",
    "investment_entries",
    "transactions",
    "stock_transactions",
    "account_entries",
    "payee_rules",
    "categories",
    "loan_balances",
    "goal_links",
    "return_assumptions",
    "family_privacy",
    "statement_lines",
)
OWN_TABLE = {
    "transactions": "transactions",
    "stocks": "stock_transactions",
    "entries": "account_entries",
    "recurring": "recurring_payments",
    "goals": "goals",
    "categories": "payee_rules",
}

# Columns as the user knows them. Others are left out of the list of what changed.
COLUMNS = {
    "account_id": "account",
    "to_account_id": "other account",
    "amount": "amount",
    "quantity": "quantity",
    "units": "units",
    "price": "price",
    "nav": "NAV",
    "charges": "charges",
    "txn_date": "date",
    "trade_date": "date",
    "entry_date": "date",
    "entry_time": "time",
    "start_date": "start",
    "end_date": "end",
    "maturity_date": "maturity",
    "txn_type": "type",
    "type": "type",
    "kind": "type",
    "scheme_code": "fund",
    "stock_id": "stock",
    "payee": "payee",
    "category_id": "category",
    "note": "note",
    "name": "name",
    "label": "name",
    "bank": "bank",
    "institution": "institution",
    "lender": "lender",
    "last4": "last digits",
    "color": "colour",
    "upi_ids": "UPI IDs",
    "opening_balance": "opening balance",
    "opened_on": "opening date",
    "low_balance": "low balance",
    "credit_limit": "credit limit",
    "card_shows": "owed or credit left",
    "statement_day": "statement day",
    "due_day": "due day",
    "rate": "interest rate",
    "compounding": "compounding",
    "payout": "payout",
    "details": "details",
    "emi": "EMI",
    "emi_day": "EMI day",
    "price_at": "order time",
    "entry_load": "entry load",
    "price_time": "order time",
    "parent_id": "main category",
    "is_hidden": "visibility",
}


@dataclass(frozen=True)
class Words:
    about: str
    title: str
    detail: str | None = None
    place: Place | None = None


@dataclass(frozen=True)
class _Change:
    """The first change of one kind in one table, and how many there were."""

    op: str
    count: int
    old: dict
    new: dict
    sales: int = 0  # how many of them were sales, where rows are trades

    @property
    def row(self) -> dict:
        """The row, as it was before unless it was added."""
        return self.new if self.op == INSERT else self.old

    @property
    def verb(self) -> str:
        return {INSERT: "Added", UPDATE: "Changed", DELETE: "Deleted"}[self.op]


Changes = dict[tuple[str, str], _Change]


def tables_of(area: str) -> tuple[str, ...]:
    return {"INVESTMENTS": INVESTMENTS, "MONEY": MONEY}[area]


# ---------- Small pieces ----------


def _day(value: str | None) -> str | None:
    return f"{(day := date.fromisoformat(value)).day} {day:%B %Y}" if value else None


def _money(value) -> str | None:
    return None if value is None else rupees(Decimal(str(value)))


def _number(value) -> str:
    return format(Decimal(str(value)).normalize(), "f")


def _join(*parts: str | None) -> str | None:
    return " · ".join(part for part in parts if part) or None


def _counted(count: int, one: str) -> str:
    return f"{count} {one}" if count == 1 else f"{count} {one}s"


def _what_changed(change: _Change, columns: dict[str, str] = COLUMNS) -> str | None:
    names = list(dict.fromkeys(columns[name] for name in columns if name in change.new))
    if not names:
        return None
    listed = f"{', '.join(names[:-1])} and {names[-1]}" if len(names) > 1 else names[0]
    return f"Changed: {listed}"


class _Names:
    """Names of what the rows point at, looked up together for a whole page. Also of rows that are gone."""

    def __init__(self, db: Session, user_id: int, changes: Iterable[Changes]):
        self._db, self._user_id = db, user_id
        rows = [change.row for item in changes for change in item.values()]
        self._rows = {
            table: self._recorded(table, {str(row[column]) for row in rows if row.get(column)})
            for table, column in (
                ("sips", "sip_id"),
                ("investments", "investment_id"),
                ("loans", "loan_id"),
                ("goals", "goal_id"),
            )
        }
        everything = rows + [row for table in self._rows.values() for row in table.values()]
        codes = {row["scheme_code"] for row in everything if row.get("scheme_code")}
        stocks = {row["stock_id"] for row in everything if row.get("stock_id")}
        funds = db.scalars(select(Mutual_Funds).where(Mutual_Funds.scheme_code.in_(codes))) if codes else []
        self._funds = {fund.scheme_code: fund.full_name for fund in funds}
        named = select(Stocks.id, Stocks.name).where(Stocks.id.in_(stocks))
        self._stocks = dict(db.execute(named).all()) if stocks else {}
        viewers = {row["viewer_id"] for row in rows if row.get("viewer_id")}
        people = db.scalars(select(Users).where(Users.id.in_(viewers))) if viewers else []
        self._people = {person.id: family_service.name_of(person) for person in people}

    def _recorded(self, table: str, keys: set[str]) -> dict[str, dict]:
        """These rows as they are now, or as they last were."""
        if not keys:
            return {}
        model = Activities.metadata.tables[table]
        now = self._db.execute(
            select(model.c.id, func.to_jsonb(model.table_valued())).where(
                model.c.user_id == self._user_id, model.c.id.in_({int(key) for key in keys})
            )
        )
        found = {str(number): row for number, row in now}
        whole = func.coalesce(ActivityChanges.old, ActivityChanges.new)
        gone = self._db.execute(
            select(ActivityChanges.row_key, whole)
            .join(Activities, Activities.id == ActivityChanges.activity_id)
            .where(
                Activities.user_id == self._user_id,
                ActivityChanges.table_name == table,
                ActivityChanges.row_key.in_(keys - found.keys()),
            )
            .ext(distinct_on(ActivityChanges.row_key))
            .order_by(ActivityChanges.row_key, ActivityChanges.id.desc())
        )
        return found | dict(gone.all())

    def asset(self, row: dict) -> str:
        """The fund or stock that a transaction or SIP is in."""
        if row.get("scheme_code"):
            return self._funds.get(row["scheme_code"], "a fund")
        return self._stocks.get(row.get("stock_id"), "a stock")

    def person(self, number: int) -> str:
        return self._people.get(number, "somebody")

    def sip(self, row: dict) -> str:
        return self.asset(self._rows["sips"].get(str(row.get("sip_id")), {}))

    def name(self, table: str, number, otherwise: str) -> str:
        return self._rows[table].get(str(number), {}).get("name") or otherwise


# ---------- One function for each table ----------


def _trade(about: str, names: _Names, change: _Change, date_column: str, size: str | None) -> Words:
    row, name = change.row, names.asset(change.row)
    is_buy = row["txn_type"] == "BUY"
    if change.op == INSERT:
        title = f"{'Bought' if is_buy else 'Sold'} {name}"
    else:
        title = f"{change.verb} a {'purchase' if is_buy else 'sale'} of {name}"
    if change.op == INSERT and change.count > 1:
        return Words(about, f"Added {_counted(change.count, 'transaction')} of {name}", _bought_and_sold(change))
    changed = _what_changed(change) if change.op == UPDATE else None
    return Words(about, title, _join(size, _day(row[date_column]), changed))


def _bought_and_sold(change: _Change) -> str:
    bought = change.count - change.sales
    parts = [_counted(bought, "purchase") if bought else None, _counted(change.sales, "sale") if change.sales else None]
    return " and ".join(part for part in parts if part)


def _fund_trade(names: _Names, change: _Change, _: Changes) -> Words:
    return _trade("FUND", names, change, "txn_date", _money(change.row["amount"]))


def _stock_trade(names: _Names, change: _Change, _: Changes) -> Words:
    row = change.row
    size = f"{_counted(row['quantity'], 'share')} at {_money(row['price'])}"
    return _trade("STOCK", names, change, "trade_date", size)


def _holding(names: _Names, changes: Changes) -> Words:
    """A fund or stock that was deleted with everything in it."""
    trades = next((changes[table, DELETE] for table in TRADES if (table, DELETE) in changes), None)
    sips = changes.get(("sips", DELETE))
    row = (trades or sips).row
    with_sips = _counted(sips.count, "SIP") if sips else None
    detail = _join(_bought_and_sold(trades) if trades else None, with_sips)
    return Words("FUND" if row.get("scheme_code") else "STOCK", f"Deleted all of {names.asset(row)}", detail)


def _purchases(changes: Changes, op: str) -> int:
    found = (changes.get((table, op)) for table in TRADES)
    return sum(change.count for change in found if change)


# A SIP's start only moves along with its schedule
SIP_COLUMNS = {**COLUMNS, "start_date": "schedule", "frequency": "schedule"}
STATUS = {"PAUSED": "Paused", "ACTIVE": "Resumed", "STOPPED": "Stopped"}


def _sip(names: _Names, change: _Change, changes: Changes) -> Words:
    row = change.row
    name = names.asset(row)
    size = _money(row["amount"]) if row.get("amount") else f"{_number(row.get('quantity') or 0)} units"
    if change.op == INSERT:
        trades = next((changes[table, INSERT] for table in TRADES if (table, INSERT) in changes), None)
        recorded = trades and f"{_bought_and_sold(trades)} recorded"
        detail = _join(f"{size}, {(row.get('frequency') or 'again and again').lower()}", recorded)
        return Words("SIP", f"Set up a SIP in {name}", detail)
    if change.op == DELETE:
        gone = _purchases(changes, DELETE)
        kept = "its purchases stayed" if not gone else f"with {_counted(gone, 'purchase')}"
        return Words("SIP", f"Deleted the SIP in {name}", _join(size, kept))
    status = STATUS.get(change.new.get("status", ""))
    return Words("SIP", f"{status or 'Changed'} the SIP in {name}", _what_changed(change, SIP_COLUMNS))


def _recorded(count: int) -> str | None:
    return f"{_counted(count, 'purchase')} recorded" if count else None


def _installment(names: _Names, change: _Change, changes: Changes) -> Words:
    name = names.sip(change.row)
    day = _day(change.row["purchase_date"]) if change.count == 1 else _counted(change.count, "purchase")
    if change.op == INSERT:
        return Words("SIP", f"Added a purchase to the SIP in {name}", day)
    if change.op == DELETE:
        return Words("SIP", f"Took a purchase out of the SIP in {name}", day)
    status = change.new.get("status")
    if status == "SKIPPED":
        what = "Skipped a purchase of" if change.count == 1 else "Skipped purchases of"
    elif change.count == 1:
        what = "Changed a purchase of"
    else:
        what = "Changed purchases of"
    return Words("SIP", f"{what} the SIP in {name}", day)


def _investment(_: _Names, change: _Change, changes: Changes) -> Words:
    row, new = change.row, change.new
    kind = TYPES[row["type"]].name if row["type"] in TYPES else None
    if kind == row["name"]:  # what it is called until somebody gives it a name
        kind = None
    detail = _join(kind, _money(row.get("amount")))
    if change.op == UPDATE:
        if new.get("moved_to_id"):
            return Words("ASSET", f"Moved {row['name']} to Accounts", detail)
        if "closed_on" in new:
            return Words("ASSET", f"{'Closed' if new['closed_on'] else 'Reopened'} {row['name']}", detail)
        return Words("ASSET", f"Changed {row['name']}", _what_changed(change) or detail)
    return Words("ASSET", f"{change.verb} {row['name']}", detail)


ENTRY = {
    "DEPOSIT": ("Paid into", "a deposit into"),
    "WITHDRAW": ("Took money out of", "a withdrawal from"),
    "BUY": ("Bought more of", "a purchase of"),
    "SELL": ("Sold some of", "a sale of"),
    "VALUE": ("Updated the value of", "a value of"),
    "RATE": ("Added a new rate to", "a rate of"),
    "INCOME": ("Added income from", "income from"),
}


def _investment_entry(names: _Names, change: _Change, _: Changes) -> Words:
    row = change.row
    name = names.name("investments", row["investment_id"], "an investment")
    added, one = ENTRY[row["kind"]]
    amount = _money(row["amount"]) if row.get("amount") is not None else None
    if amount is None and row.get("quantity"):
        amount = f"{_number(row['quantity'])} at {_money(row['price'])}"
    title = f"{added} {name}" if change.op == INSERT else f"{change.verb} {one} {name}"
    return Words("ASSET", title, _join(amount, _day(row["entry_date"])))


def _loan(_: _Names, change: _Change, changes: Changes) -> Words:
    detail = _what_changed(change) if change.op == UPDATE else None
    owed = changes.get(("loan_balances", INSERT))
    if change.op == INSERT and owed:
        detail = f"{_money(owed.new['owed'])} owed"
    return Words("LOAN", f"{change.verb} the loan {change.row['name']}", detail)


def _loan_balance(names: _Names, change: _Change, _: Changes) -> Words:
    now = {**change.old, **change.new}
    name = names.name("loans", now["loan_id"], "a loan")
    return Words("LOAN", f"Updated what is owed on {name}", _join(_money(now["owed"]), _day(now["on_date"])))


def _account(_: _Names, change: _Change, __: Changes) -> Words:
    name = change.row["name"]
    if "closed_on" in change.new and change.op == UPDATE:
        return Words("ACCOUNT", f"{'Closed' if change.new['closed_on'] else 'Reopened'} {name}")
    detail = _what_changed(change) if change.op == UPDATE else None
    return Words("ACCOUNT", f"{change.verb} the account {name}", detail)


RECURRING_COLUMNS = {
    **COLUMNS,
    "start_date": "schedule",
    "next_index": "schedule",
    "investment_id": "what it goes into",
    "loan_id": "what it goes into",
}


def _payments(changes: Changes) -> list[_Change]:
    """What a recurring payment recorded: expenses, or deposits into an investment."""
    found = (changes.get((table, INSERT)) for table in ("account_entries", "investment_entries"))
    return [change for change in found if change]


def _paid(changes: Changes) -> str | None:
    count = sum(change.count for change in _payments(changes))
    return f"{_counted(count, 'payment')} recorded" if count else None


def _recurring(_: _Names, change: _Change, changes: Changes) -> Words:
    row, new = change.row, change.new
    name, amount = row["name"], _money(row["amount"])
    start = date.fromisoformat(row["start_date"])
    if change.op == INSERT:
        often = describe_schedule(row["interval_count"], row["interval_unit"], start, row["repeat_on"]).lower()
        return Words("RECURRING", f"Set up the recurring payment {name}", _join(f"{amount}, {often}", _paid(changes)))
    if change.op == DELETE:
        return Words("RECURRING", f"Deleted the recurring payment {name}", _join(amount, "what it paid stayed"))
    if "is_paused" in new:
        return Words("RECURRING", f"{'Paused' if new['is_paused'] else 'Resumed'} the recurring payment {name}", amount)
    if new.keys() == {"next_index"} and not _payments(changes):
        day = occurrence(start, row["interval_count"], row["interval_unit"], row["next_index"], row["repeat_on"])
        return Words("RECURRING", f"Skipped a payment of {name}", _join(amount, _day(day.isoformat())))
    return Words("RECURRING", f"Changed the recurring payment {name}", _what_changed(change, RECURRING_COLUMNS))


def _recurring_paid(change: _Change, changes: Changes) -> Words:
    """By the daily job."""
    first, amount = _payments(changes)[0], _money(change.row["amount"])
    detail = _day(first.row["entry_date"]) if first.count == 1 else _counted(first.count, "payment")
    return Words("RECURRING", f"Paid {change.row['name']}", _join(amount, detail))


def _several_payments(changes: Changes) -> Words | None:
    """SIPs, recurring payments and EMIs that were changed together."""
    counts = {
        what: sum(changes[table, op].count for op in (UPDATE, DELETE) if (table, op) in changes)
        for table, what in (("sips", "SIP"), ("recurring_payments", "recurring payment"), ("loans", "EMI"))
    }
    told = [_counted(count, what) for what, count in counts.items() if count]
    return Words("RECURRING", f"Changed {' and '.join(told)}") if sum(counts.values()) > 1 else None


PAYMENT = {"EXPENSE": "expense", "INCOME": "income", "TRANSFER": "transfer", "CORRECTION": "balance correction"}


def _payment(_: _Names, change: _Change, __: Changes) -> Words:
    row = change.row
    if change.count > 1:
        return Words("PAYMENT", f"{change.verb} {_counted(change.count, 'transaction')}", _what_changed(change))
    kind = PAYMENT[row["kind"]]
    article = {"expense": "an ", "income": "", "transfer": "a ", "balance correction": "a "}[kind]
    who = row.get("payee") or row.get("note")
    changed = _what_changed(change) if change.op == UPDATE else None
    title = f"{change.verb} {article}{kind}" + (f": {who}" if who else "")
    return Words("PAYMENT", title, _join(_money(row["amount"]), _day(row["entry_date"]), changed))


def _rule(_: _Names, change: _Change, changes: Changes) -> Words:
    sorted_too = changes.get(("account_entries", UPDATE))
    detail = f"{_counted(sorted_too.count, 'transaction')} sorted with it" if sorted_too else None
    return Words("CATEGORY", f"{change.verb} the rule for {change.row['label']}", detail)


def _category(_: _Names, change: _Change, __: Changes) -> Words:
    name = change.row["name"]
    new = change.new
    if change.op == UPDATE and new.get("name"):
        return Words("CATEGORY", f"Renamed the category {name}", f"Now {new['name']}")
    if change.op == UPDATE and "is_hidden" in new:
        return Words("CATEGORY", f"{'Hid' if new['is_hidden'] else 'Showed'} the category {name}")
    return Words("CATEGORY", f"{change.verb} the category {name}")


def _statement(_: _Names, change: _Change, changes: Changes) -> Words:
    row = change.row
    period = f"{_day(row['since'])} to {_day(row['until'])}"
    if change.op == INSERT:
        return Words("STATEMENT", f"Read the statement {row['file_name']}", period)
    if change.op == DELETE:
        gone = changes.get(("account_entries", DELETE))
        with_it = f"with {_counted(gone.count, 'transaction')}" if gone else None
        return Words("STATEMENT", f"Deleted the statement {row['file_name']}", _join(period, with_it))
    added = changes.get(("account_entries", INSERT))
    count = f"{_counted(added.count, 'transaction')} added" if added else None
    return Words("STATEMENT", f"Saved the statement {row['file_name']}", _join(period, count))


GOAL_COLUMNS = {
    "name": "name",
    "kind": "type",
    "target_amount": "amount",
    "target_date": "date",
    "inflation": "price rise",
    "monthly": "monthly money",
    "monthly_in": "monthly money",
}


def _goal(_: _Names, change: _Change, changes: Changes) -> Words:
    row, new = change.row, change.new
    size = _join(_money(row["target_amount"]), _day(row["target_date"]))
    if change.op != UPDATE:
        return Words("GOAL", f"{change.verb} the goal {row['name']}", size)
    if "done_on" in new:
        return Words("GOAL", f"{'Finished' if new['done_on'] else 'Reopened'} the goal {row['name']}", size)
    if new.keys() == {"priority"}:
        return Words("GOAL", "Changed the order of your goals")
    linked = any(table == "goal_links" for table, _op in changes)
    detail = _what_changed(change, GOAL_COLUMNS) or ("Changed: what counts for it" if linked else None)
    return Words("GOAL", f"Changed the goal {row['name']}", detail)


def _goal_link(names: _Names, change: _Change, _: Changes) -> Words:
    name = names.name("goals", change.row["goal_id"], "a goal")
    return Words("GOAL", f"Changed what counts for the goal {name}")


def _expected_returns(_: _Names, __: _Change, ___: Changes) -> Words:
    return Words("GOAL", "Changed the returns you expect")


SEEN = {"HIDDEN": "Its amount still counts", "LEFT_OUT": "Its amount is left out too"}


def _privacy(names: _Names, change: _Change, _: Changes) -> Words:
    """`old` is the whole row and `new` only what changed, except for a row that was added."""
    row = change.row
    if change.count > 1:
        what = f"{change.count} investments and transactions"
    elif row.get("investment_id"):
        what = names.name("investments", row["investment_id"], "an investment")
    elif row.get("scheme_code") or row.get("stock_id"):
        what = names.asset(row)
    else:
        what = "a transaction"
    who = names.person(row["viewer_id"]) if row.get("viewer_id") else "your family"
    if change.op == DELETE:
        if row.get("viewer_id"):
            return Words("FAMILY", f"Let {who} see the same of {what} as everybody")
        return Words("FAMILY", f"Showed {what} to your family again")
    level = change.new["level"]
    if level == "SHOWN":
        return Words("FAMILY", f"Showed {what} to {who}")
    return Words("FAMILY", f"Hid {what} from {who}", SEEN[level])


WORDS: dict[str, Callable[[_Names, _Change, Changes], Words]] = {
    "transactions": _fund_trade,
    "stock_transactions": _stock_trade,
    "sips": _sip,
    "sip_installments": _installment,
    "investments": _investment,
    "investment_entries": _investment_entry,
    "loans": _loan,
    "loan_balances": _loan_balance,
    "accounts": _account,
    "account_entries": _payment,
    "recurring_payments": _recurring,
    "payee_rules": _rule,
    "categories": _category,
    "statement_imports": _statement,
    "goals": _goal,
    "goal_links": _goal_link,
    "return_assumptions": _expected_returns,
    "family_privacy": _privacy,
}


# ---------- Putting it together ----------


def _changes(db: Session, activity_ids: Sequence[int]) -> dict[int, Changes]:
    one_kind = (ActivityChanges.activity_id, ActivityChanges.table_name, ActivityChanges.op)
    values = func.coalesce(ActivityChanges.new, ActivityChanges.old)
    sales = func.count().filter(values["txn_type"].astext == "SELL").over(partition_by=one_kind)
    rows = db.execute(
        select(*one_kind, func.count().over(partition_by=one_kind), sales, ActivityChanges.old, ActivityChanges.new)
        .where(ActivityChanges.activity_id.in_(activity_ids))
        .ext(distinct_on(*one_kind))
        .order_by(*one_kind, ActivityChanges.id)
    )
    result: dict[int, Changes] = defaultdict(dict)
    for activity_id, table, op, count, sold, old, new in rows:
        result[activity_id][table, op] = _Change(op, count, old or {}, new or {}, sold)
    return result


def _main_change(action: str, changes: Changes) -> tuple[str, _Change] | None:
    own = OWN_TABLE.get(action.partition(".")[0])
    for table in dict.fromkeys((own, *MOST_TELLING)):
        for op in (INSERT, DELETE, UPDATE):
            if table in WORDS and (table, op) in changes:
                return table, changes[table, op]
    return None


def _one(names: _Names, activity: Activities, changes: Changes) -> Words:
    main = _main_change(activity.action, changes)
    if main is None:
        return Words("OTHER", "Made a change")
    if activity.action in HOLDING_DELETED:
        return _holding(names, changes)
    if activity.action == "recurring.change_payments" and (many := _several_payments(changes)):
        return many
    table, change = main
    if activity.kind == APP and table == "sip_installments" and (bought := _purchases(changes, INSERT)):
        return Words("SIP", f"Your SIP bought {names.sip(change.row)}", _recorded(bought))
    if activity.kind == APP and table == "recurring_payments" and _payments(changes):
        return _recurring_paid(change, changes)
    return WORDS[table](names, change, changes)


def describe(db: Session, user_id: int, activities: Sequence[Activities]) -> dict[int, Words]:
    """The words for each activity, by its id."""
    first = {item.id: max(item.undid) for item in activities if item.undid}
    undone = db.scalars(select(Activities).where(Activities.id.in_(first.values()))).all() if first else []
    known = {item.id: item for item in [*undone, *activities]}
    changes = _changes(db, list(known))
    names = _Names(db, user_id, changes.values())
    places = activity_places.find(db, user_id, _touched(activities, changes))
    plain = {
        number: replace(_one(names, item, changes[number]), place=places.get(number))
        for number, item in known.items()
        if item.undid is None
    }
    return {item.id: _undoing(item, plain[first[item.id]]) if item.undid else plain[item.id] for item in activities}


def _touched(activities: Sequence[Activities], changes: dict[int, Changes]) -> dict[int, activity_places.Touched]:
    """What each one is about. An undo is about several things at once, so it has no page."""
    result = {}
    for item in activities:
        main = None if item.undid else _main_change(item.action, changes[item.id])
        if main:
            table, change = main
            result[item.id] = activity_places.Touched(table, change.row, change.count)
    return result


def _undoing(activity: Activities, newest: Words) -> Words:
    others = len(activity.undid) - 1
    title = {UNDO: "Undid", PUT_BACK: "Put back"}[activity.kind] + f" {_counted(others + 1, 'action')}"
    return Words("UNDO", title, newest.title + (f", and {others} more" if others else ""))
