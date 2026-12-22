"""The whole wealth of a user: accounts and investments, less what is owed on cards and loans.

This is the only file that brings accounts, investments, spending and loans together.
"""

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.calculations.sampling import sample_dates
from app.core.errors import InvalidRequest
from app.schemas.wealth import AttentionOut, MonthOut, WealthOut, WealthPart, WealthPoint
from app.services import (
    balance_service,
    entry_service,
    investment_service,
    loan_service,
    portfolio_service,
    sip_service,
    spending_service,
)
from app.services.balance_service import Book
from app.services.contracts import Position
from app.services.loan_service import Loan
from app.utils.dates import in_days, today
from app.utils.money import rupees

ZERO = Decimal(0)
SOON = timedelta(days=5)


@dataclass
class Everything:
    book: Book
    positions: list[Position]
    loans: list[Loan]

    def balances(self, day: date) -> tuple[Decimal, Decimal]:
        """What the accounts hold, and what is owed on cards and overdrawn accounts."""
        found = [self.book.balance(key, day) for key in self.book.accounts]
        return sum((item for item in found if item > 0), ZERO), -sum((item for item in found if item < 0), ZERO)

    def invested_on(self, day: date) -> Decimal:
        return sum((item.snapshot_on(day).value for item in self.positions), ZERO)

    def owed_on(self, day: date) -> Decimal:
        return sum((loan.owed_on(day) for loan in self.loans), ZERO)

    def total_on(self, day: date) -> Decimal:
        held, cards = self.balances(day)
        return held + self.invested_on(day) - cards - self.owed_on(day)

    def first_day(self) -> date | None:
        days = [account.opened_on for account in self.book.accounts.values()]
        days += [flow.on for item in self.positions for flow in item.flows]
        days += [loan.balances[0].on_date for loan in self.loans]
        return min(days, default=None)

    def newly_added(self, since: date) -> Decimal:
        """Accounts and loans that began in the period weren't earned or lost in it, only added to the app."""
        accounts = (item.opening_balance for item in self.book.accounts.values() if item.opened_on >= since)
        loans = (loan.balances[0].owed for loan in self.loans if loan.balances[0].on_date >= since)
        return sum(accounts, ZERO) - sum(loans, ZERO)


def _load(db: Session, user_id: int) -> Everything:
    return Everything(
        balance_service.book(db, user_id), portfolio_service.positions(db, user_id), loan_service.all_of(db, user_id)
    )


def overview(db: Session, user_id: int) -> WealthOut:
    everything = _load(db, user_id)
    now, first = today(), today().replace(day=1)
    held, cards = everything.balances(now)
    # Not from snapshot_on: the page of investments shows exactly this value
    investments = sum((item.value for item in everything.positions), ZERO)
    loans = everything.owed_on(now)
    total = held + investments - cards - loans
    newly_added = everything.newly_added(first)
    return WealthOut(
        total=total,
        accounts=held,
        investments=investments,
        cards=cards,
        loans=loans,
        change=total - everything.total_on(first - timedelta(days=1)) - newly_added,
        newly_added=newly_added,
        month=_month(db, user_id, first),
        parts=_parts(everything),
        attention=_attention(db, user_id, everything),
    )


def _month(db: Session, user_id: int, first: date) -> MonthOut:
    income, spent = (spending_service.total(db, user_id, kind, first, today()) for kind in ("INCOME", "EXPENSE"))
    invested = -sum(
        (
            item.amount
            for item in balance_service.movements(db, user_id)
            if item.source != entry_service.SOURCE and first <= item.on <= today()
        ),
        ZERO,
    )
    return MonthOut(since=first, income=income, spent=spent, invested=invested, left=income - spent - invested)


def _parts(everything: Everything) -> list[WealthPart]:
    parts = []
    for account in everything.book.accounts.values():
        if value := everything.book.balance(account.id):
            group = "ACCOUNTS" if value > 0 else "CARDS"
            parts.append(
                WealthPart(group=group, kind=account.type, ref=str(account.id), name=account.name, value=value)
            )
    parts += [
        WealthPart(group="INVESTMENTS", kind=item.asset_type, ref=item.ref, name=item.name, value=item.value)
        for item in everything.positions
        if item.value
    ]
    parts += [
        WealthPart(group="LOANS", kind="LOAN", ref=str(loan.details.id), name=loan.details.name, value=-loan.owed)
        for loan in everything.loans
        if loan.owed
    ]
    return sorted(parts, key=lambda part: -abs(part.value))


def timeline(db: Session, user_id: int, since: date | None = None, until: date | None = None) -> list[WealthPoint]:
    end = min(until or today(), today())
    if since and since > end:
        raise InvalidRequest("The first day of the period is after the last one")
    everything = _load(db, user_id)
    first = everything.first_day()
    if first is None or first > end:
        return []
    points = []
    for day in sample_dates(max(first, since or first), end):
        held, cards = everything.balances(day)
        investments, owed = everything.invested_on(day), cards + everything.owed_on(day)
        points.append(
            WealthPoint(
                date=day,
                accounts=round(float(held), 2),
                investments=round(float(investments), 2),
                owed=round(float(owed), 2),
                total=round(float(held + investments - owed), 2),
            )
        )
    return points


# ---------- What needs attention ----------


@dataclass
class _Payment:
    kind: str
    what: str
    on: date
    amount: Decimal
    account_id: int | None
    ref: str


def _attention(db: Session, user_id: int, everything: Everything) -> list[AttentionOut]:
    result = [
        *_payments(db, user_id, everything),
        *_card_bills(everything),
        *_low_balances(everything),
        *_unsorted(db, user_id),
        *_without_account(db, user_id, everything),
        *_old_savings(db, user_id),
    ]
    return sorted(result, key=lambda item: not item.is_urgent)


def _payments(db: Session, user_id: int, everything: Everything) -> list[AttentionOut]:
    """SIPs, instalments and EMIs of the next five days, checked in order against what the account has."""
    until = today() + SOON
    coming = [
        _Payment("SIP", f"{rupees(item.amount)} SIP in {item.name}", item.on, item.amount, item.account_id, item.ref)
        for item in sip_service.due_until(db, user_id, until)
    ]
    coming += [
        _Payment(
            "INSTALMENT", f"{rupees(item.amount)} for {item.name}", item.on, item.amount, item.account_id, item.ref
        )
        for item in investment_service.instalments_until(db, user_id, until)
    ]
    coming += [
        _Payment(
            "EMI",
            f"{rupees(loan.details.emi)} EMI for {loan.details.name}",
            loan.next_due,
            loan.details.emi,
            loan.details.account_id,
            str(loan.details.id),
        )
        for loan in everything.loans
        if loan.next_due and loan.next_due <= until
    ]
    left = {key: everything.book.available(key) for key in everything.book.accounts}
    result = []
    for item in sorted(coming, key=lambda item: item.on):
        text = f"Your {item.what} is due {in_days(item.on, today())}"
        is_short = item.account_id is not None and left[item.account_id] < item.amount
        if item.account_id is not None:
            if is_short:
                text += f" and {everything.book.accounts[item.account_id].name} has {rupees(left[item.account_id])}"
            left[item.account_id] -= item.amount
        result.append(AttentionOut(kind=item.kind, text=f"{text}.", is_urgent=is_short, ref=item.ref))
    return result


def _card_bills(everything: Everything) -> list[AttentionOut]:
    result = []
    for account in everything.book.accounts.values():
        balance = everything.book.balance(account.id)
        due = balance_service.next_due(account, today())
        if account.closed_on is None and balance < 0 and due and due <= today() + SOON:
            text = f"The {account.name} bill is due {in_days(due, today())}. {rupees(-balance)} is owed."
            result.append(AttentionOut(kind="CARD_BILL", text=text, is_urgent=True, ref=str(account.id)))
    return result


def _low_balances(everything: Everything) -> list[AttentionOut]:
    result = []
    for account in everything.book.accounts.values():
        balance = everything.book.balance(account.id)
        if account.closed_on is None and account.low_balance is not None and balance < account.low_balance:
            text = f"{account.name} has {rupees(balance)}, less than the {rupees(account.low_balance)} you want in it."
            result.append(AttentionOut(kind="LOW_BALANCE", text=text, is_urgent=True, ref=str(account.id)))
    return result


def _unsorted(db: Session, user_id: int) -> list[AttentionOut]:
    count = entry_service.list_page(db, user_id, uncategorised=True, limit=1).total
    if not count:
        return []
    text = "1 transaction has no category." if count == 1 else f"{count} transactions have no category."
    return [AttentionOut(kind="CATEGORY", text=text, is_urgent=False)]


def _without_account(db: Session, user_id: int, everything: Everything) -> list[AttentionOut]:
    """SIPs from before there were accounts. Asked until each has one."""
    if not everything.book.accounts:
        return []
    return [
        AttentionOut(
            kind="NO_ACCOUNT",
            text=f"Which account pays your SIP in {item.scheme_name}?",
            is_urgent=False,
            ref=str(item.id),
        )
        for item in sip_service.without_account(db, user_id)
    ]


def _old_savings(db: Session, user_id: int) -> list[AttentionOut]:
    return [
        AttentionOut(
            kind="SAVINGS",
            text=f"Move {item.name} to Accounts, so you can add spending from it.",
            is_urgent=False,
            ref=str(item.id),
        )
        for item in investment_service.savings_to_move(db, user_id)
    ]
