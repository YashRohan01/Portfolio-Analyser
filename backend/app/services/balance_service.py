"""Merges everything that moves money in or out of an account into balances and statements.

This is the only file that knows about all of them. Each provider returns AccountMovements, so nothing is
copied: changing or deleting a payment changes the balance by itself.
"""

from collections import defaultdict
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy.orm import Session

from app.calculations.sampling import sample_dates
from app.core.errors import Conflict
from app.models import Accounts
from app.schemas.accounts import AccountOut, BalancePoint, BalanceTrend, StatementLine, StatementPage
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


@dataclass
class Book:
    """All accounts of one user with what went in and out of each, oldest first."""

    accounts: dict[int, Accounts]
    movements: dict[int, list[AccountMovement]]

    def balance(self, account_id: int, on: date | None = None) -> Decimal:
        """At the end of a day. Before the account was opened there was nothing in it."""
        account, day = self.accounts[account_id], on or today()
        if day < account.opened_on:
            return ZERO
        moved = (item.amount for item in self.movements[account_id] if item.on <= day)
        return account.opening_balance + sum(moved, ZERO)

    def balances(self, account_id: int, days: list[date]) -> list[Decimal]:
        """At the end of each of these days, oldest first. What comes in and goes out on one day cancels out."""
        account, items = self.accounts[account_id], self.movements[account_id]
        found, balance, at = [], account.opening_balance, 0
        for day in days:
            while at < len(items) and items[at].on <= day:
                balance += items[at].amount
                at += 1
            found.append(ZERO if day < account.opened_on else balance)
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
        if item.on >= accounts[item.account_id].opened_on:
            by_account[item.account_id].append(item)
    for items in by_account.values():
        items.sort(key=lambda item: (item.on, item.at, item.order))
    return Book(accounts, by_account)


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
        opening_balance=account_service.signed(account, account.opening_balance),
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
    owned = account_service.find(db, user_id, account_id)
    items = book(db, user_id).movements[account_id]
    lines, balance = [], owned.opening_balance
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
    owned = account_service.find(db, user_id, account_id)
    start = max(owned.opened_on, since or owned.opened_on)
    end = min(until or today(), today())
    if start > end:
        return []
    days = sample_dates(start, end, DAILY_FOR)
    balances = book(db, user_id).balances(account_id, days)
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
    first = min((account.opened_on for account in chosen), default=end)
    start = max(first, since or first)

    days = sample_dates(start, end, DAILY_FOR) if chosen else []
    together = [sum(day, ZERO) for day in zip(*(found.balances(account.id, days) for account in chosen), strict=True)]
    points = [BalancePoint(date=day, balance=float(balance)) for day, balance in zip(days, together, strict=True)]
    before, now = (together[0], together[-1]) if points else (ZERO, ZERO)
    added = sum((account.opening_balance for account in chosen if start < account.opened_on <= end), ZERO)
    return BalanceTrend(points=points, now=now, before=before, added=added, change=now - before - added)


def correct(db: Session, user_id: int, account_id: int, stated: Decimal) -> None:
    """Bring the balance in step with what the bank says."""
    lock_user(db, user_id)
    owned = account_service.find_open(db, user_id, account_id)
    difference = account_service.signed(owned, stated) - book(db, user_id).balance(account_id)
    if not difference:
        raise Conflict("The balance is already right")
    entry_service.correct(db, user_id, account_id, today(), difference)


def close(db: Session, user_id: int, account_id: int) -> None:
    owned = account_service.find_open(db, user_id, account_id)
    left = book(db, user_id).balance(account_id)
    if left:
        what = f"{rupees(-left)} is still owed on it" if left < 0 else f"{rupees(left)} is still in it"
        raise Conflict(f"{owned.name} can't be closed yet: {what}. Add a transfer or correct the balance first.")
    account_service.close(db, user_id, account_id, today())
