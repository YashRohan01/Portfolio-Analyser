"""Merges everything that moves money in or out of an account into balances and statements.

This is the only file that knows about all of them. Each provider returns AccountMovements, so nothing is
copied: changing or deleting a payment changes the balance by itself.
"""

from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.calculations.sampling import sample_dates
from app.core.errors import Conflict
from app.models import AccountEntries, Accounts, StatementImports
from app.schemas.accounts import AccountIn, AccountOut, BalancePoint, BalanceTrend, StatementLine, StatementPage
from app.schemas.ids import RowId
from app.schemas.in_the_way import InTheWay
from app.services import account_service, entry_service, investment_service, stock_service, transaction_service
from app.services.contracts import AccountMovement
from app.services.transaction_service import lock_user
from app.utils.dates import monthly_on, today
from app.utils.money import rupees

PROVIDERS: list[Callable[[Session, int], list[AccountMovement]]] = [
    entry_service.movements,
    transaction_service.movements,
    stock_service.movements,
    investment_service.movements,
]

ZERO = Decimal(0)
DAILY_FOR = 366  # a graph of up to a year has a point for the end of every day


@dataclass(frozen=True)
class Start:
    """The first day of an account, and what was in it before the movements of that day."""

    on: date
    balance: Decimal


@dataclass(frozen=True)
class Printed:
    """What the bank says was in an account at the end of a statement."""

    since: date
    until: date
    closing: Decimal


@dataclass
class Book:
    """All accounts of one user with what went in and out of each, oldest first."""

    accounts: dict[int, Accounts]
    movements: dict[int, list[AccountMovement]]
    starts: dict[int, Start]

    def balance(self, account_id: int, on: date | None = None) -> Decimal:
        """At the end of a day. Before the account was opened there was nothing in it."""
        start, day = self.starts[account_id], on or today()
        if day < start.on:
            return ZERO
        moved = (item.amount for item in self.movements[account_id] if item.on <= day)
        return start.balance + sum(moved, ZERO)

    def balances(self, account_id: int, days: list[date]) -> list[Decimal]:
        """At the end of each of these days, oldest first. What comes in and goes out on one day cancels out."""
        start, items = self.starts[account_id], self.movements[account_id]
        found, balance, at = [], start.balance, 0
        for day in days:
            while at < len(items) and items[at].on <= day:
                balance += items[at].amount
                at += 1
            found.append(ZERO if day < start.on else balance)
        return found

    def available(self, account_id: int) -> Decimal:
        """What can still be spent: a credit card adds its limit."""
        return self.balance(account_id) + (self.accounts[account_id].credit_limit or ZERO)


def movements(db: Session, user_id: int) -> list[AccountMovement]:
    return [item for provider in PROVIDERS for item in provider(db, user_id)]


def book(db: Session, user_id: int) -> Book:
    accounts = {account.id: account for account in account_service.all_of(db, user_id)}
    by_account: dict[int, list[AccountMovement]] = defaultdict(list)
    for item in movements(db, user_id):
        # The opening balance already includes everything before it
        opened_on = accounts[item.account_id].opened_on
        if opened_on is None or item.on >= opened_on:
            by_account[item.account_id].append(item)
    for items in by_account.values():
        items.sort(key=lambda item: (item.on, item.at, item.order))
    printed = _printed(db, [account.id for account in accounts.values() if account.opened_on is None])
    starts = {key: _start(account, by_account[key], printed.get(key)) for key, account in accounts.items()}
    return Book(accounts, by_account, starts)


def _printed(db: Session, account_ids: list[int]) -> dict[int, Printed]:
    """The newest balance that a saved statement gives for each of these accounts."""
    if not account_ids:
        return {}
    rows = db.execute(
        select(
            StatementImports.account_id,
            StatementImports.since,
            StatementImports.until,
            StatementImports.closing_balance,
        )
        .where(
            StatementImports.account_id.in_(account_ids),
            StatementImports.status == "SAVED",
            StatementImports.closing_balance.is_not(None),
            StatementImports.breaks == 0,
        )
        .order_by(StatementImports.until, StatementImports.id)
    )
    return {account_id: Printed(since, until, closing) for account_id, since, until, closing in rows}


def _start(account: Accounts, items: list[AccountMovement], printed: Printed | None) -> Start:
    """What the user gave. Without that, whatever makes the account end up at the balance of its newest statement.

    So statements can come in any order, months can be missing, and a payment that is typed as well doesn't count
    twice. An account without a statement starts from nothing."""
    if account.opened_on is not None:
        return Start(account.opened_on, account.opening_balance)
    days = [today(), *(item.on for item in items[:1])]
    if printed is None:
        return Start(min(days), ZERO)
    moved = sum((item.amount for item in items if item.on <= printed.until), ZERO)
    return Start(min(*days, printed.since), printed.closing - moved)


def next_due(account: Accounts, after: date) -> date | None:
    """The next day the card bill has to be paid."""
    return None if account.due_day is None else monthly_on(account.due_day, after)


def _out(accounts: Book, account: Accounts, last_used: int | None) -> AccountOut:
    balance = accounts.balance(account.id)
    is_open = account.closed_on is None
    return AccountOut(
        id=account.id,
        type=account.type,
        name=account.name,
        bank=account.bank,
        last4=account.last4,
        color=account.color or account_service.default_color(account),
        upi_ids=account.upi_ids,
        opening_balance=None if account.opened_on is None else account_service.signed(account, account.opening_balance),
        opened_on=account.opened_on,
        low_balance=account.low_balance,
        credit_limit=account.credit_limit,
        statement_day=account.statement_day,
        due_day=account.due_day,
        card_shows=account.card_shows,
        closed_on=account.closed_on,
        balance=balance,
        available=accounts.available(account.id),
        next_due=next_due(account, today()) if is_open and balance < 0 else None,
        is_low=is_open and account.low_balance is not None and balance < account.low_balance,
        last_used=account.id == last_used,
    )


def accounts(db: Session, user_id: int) -> list[AccountOut]:
    found, last_used = book(db, user_id), entry_service.last_account(db, user_id)
    return [_out(found, account, last_used) for account in found.accounts.values()]


def account(db: Session, user_id: int, account_id: int) -> AccountOut:
    owned = account_service.find(db, user_id, account_id)
    return _out(book(db, user_id), owned, entry_service.last_account(db, user_id))


def _trade(item: AccountMovement) -> InTheWay | None:
    if item.trade is None:
        return None
    table, number, kind = item.trade
    return InTheWay(id=RowId.of(table, number), kind=kind, on=item.on)


def statement(db: Session, user_id: int, account_id: int, limit: int, offset: int) -> StatementPage:
    """Every movement of an account with the balance after it, newest first."""
    account_service.find(db, user_id, account_id)
    found = book(db, user_id)
    items = found.movements[account_id]
    lines, balance = [], found.starts[account_id].balance
    for item in items:
        balance += item.amount
        lines.append((item, balance))
    lines.reverse()
    shown = lines[offset : offset + limit]
    own = [item.entry_id for item, _ in shown if item.entry_id is not None]
    entries = entry_service.get_many(db, user_id, own)
    return StatementPage(
        total=len(lines),
        items=[
            StatementLine(
                on=item.on,
                amount=item.amount,
                balance=after,
                label=item.label,
                source=item.source,
                ref=item.ref,
                entry=entries.get(item.entry_id),
                trade=_trade(item),
                is_recurring=item.is_recurring,
            )
            for item, after in shown
        ],
    )


def history(db: Session, user_id: int, account_id: int, since: date | None, until: date | None) -> list[BalancePoint]:
    account_service.find(db, user_id, account_id)
    found = book(db, user_id)
    first = found.starts[account_id].on
    start = max(first, since or first)
    end = min(until or today(), today())
    if start > end:
        return []
    days = sample_dates(start, end, DAILY_FOR)
    balances = found.balances(account_id, days)
    return [BalancePoint(date=day, balance=float(balance)) for day, balance in zip(days, balances, strict=True)]


def trend(
    db: Session, user_id: int, account_ids: list[int] | None, since: date | None, until: date | None
) -> BalanceTrend:
    """The balance of several accounts together, or of all of them."""
    found = book(db, user_id)
    if account_ids:
        for account_id in account_ids:
            account_service.find(db, user_id, account_id)
    chosen = [found.accounts[key] for key in sorted(set(account_ids or found.accounts))]
    end = min(until or today(), today())
    starts = [found.starts[account.id] for account in chosen]
    first = min((item.on for item in starts), default=end)
    start = max(first, since or first)

    days = sample_dates(start, end, DAILY_FOR) if chosen else []
    together = [sum(day, ZERO) for day in zip(*(found.balances(account.id, days) for account in chosen), strict=True)]
    points = [BalancePoint(date=day, balance=float(balance)) for day, balance in zip(days, together, strict=True)]
    before, now = (together[0], together[-1]) if points else (ZERO, ZERO)
    added = sum((item.balance for item in starts if start < item.on <= end), ZERO)
    return BalanceTrend(points=points, now=now, before=before, added=added, change=now - before - added)


def correct(db: Session, user_id: int, account_id: int, stated: Decimal) -> None:
    """Bring the balance in step with what the bank says."""
    lock_user(db, user_id)
    owned = account_service.find_open(db, user_id, account_id)
    difference = account_service.signed(owned, stated) - book(db, user_id).balance(account_id)
    if not difference:
        raise Conflict("The balance is already right")
    entry_service.correct(db, user_id, account_id, today(), difference)


def change(db: Session, user_id: int, account_id: int, details: AccountIn) -> None:
    lock_user(db, user_id)
    said = corrected(db, user_id, account_id) if details.opened_on is None else []
    account_service.change(db, user_id, account_id, details)
    hold(db, user_id, account_id, said)
    db.commit()


# ---------- Corrections of an account without a starting amount ----------


@dataclass(frozen=True)
class Said:
    """The balance that the user gave for a day."""

    entry_id: int
    on: date
    balance: Decimal


def corrected(db: Session, user_id: int, account_id: int) -> list[Said]:
    """What the user said the balance is, oldest first. Ask before a change that moves the start of the account."""
    rows = db.execute(
        select(AccountEntries.id, AccountEntries.entry_date)
        .where(AccountEntries.account_id == account_id, AccountEntries.kind == "CORRECTION")
        .order_by(AccountEntries.entry_date, AccountEntries.id)
    ).all()
    found = book(db, user_id) if rows else None
    return [Said(entry_id, on, found.balance(account_id, on)) for entry_id, on in rows]


def hold(db: Session, user_id: int, account_id: int, said: list[Said]) -> None:
    """A correction is saved as a difference. After a statement moved what is before it, it still has to end up at the
    balance the user gave. Those after it follow by themselves, and a newer statement knows better."""
    if not said or account_service.find(db, user_id, account_id).opened_on is not None:
        return
    db.flush()
    printed = _printed(db, [account_id]).get(account_id)
    first = next((item for item in said if printed is None or item.on > printed.until), None)
    entry = first and db.get(AccountEntries, first.entry_id)
    if not entry:
        return
    amount = entry.amount + first.balance - book(db, user_id).balance(account_id, first.on)
    if amount:
        entry.amount = amount
    else:
        db.delete(entry)
    db.flush()


def close(db: Session, user_id: int, account_id: int) -> None:
    owned = account_service.find_open(db, user_id, account_id)
    left = book(db, user_id).balance(account_id)
    if left:
        what = f"{rupees(-left)} is still owed on it" if left < 0 else f"{rupees(left)} is still in it"
        raise Conflict(f"{owned.name} can't be closed yet: {what}. Add a transfer or correct the balance first.")
    account_service.close(db, user_id, account_id, today())
