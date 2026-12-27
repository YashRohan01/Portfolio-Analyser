"""Accounts with money going in and out: PPF, EPF, savings accounts, and things the user values by hand.

The account is replayed month by month. Interest is worked out on the balance the scheme counts, and added
to the account at the end of March (or of every quarter).
"""

from bisect import bisect_right
from collections import defaultdict
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal

from dateutil.relativedelta import relativedelta

from app.calculations.ledger import NotEnoughUnits
from app.calculations.rates import RateHistory

ZERO = Decimal(0)
CENT = Decimal("0.01")

# Which balance earns interest in a month
FROM_FIFTH = "FROM_FIFTH"  # PPF, Sukanya Samriddhi: the lowest between the 5th and the end of the month
OPENING = "OPENING"  # EPF: what was there when the month began
DAILY = "DAILY"  # savings accounts: every day's balance
NONE = "NONE"  # no interest: worth what the user says


@dataclass(frozen=True)
class Movement:
    on: date
    kind: str  # DEPOSIT, WITHDRAW, or VALUE for "it is worth this much now"
    amount: Decimal
    entry_id: int = 0  # where it is saved


@dataclass(frozen=True)
class AccountStep:
    on: date
    invested: Decimal
    value: Decimal


@dataclass
class Account:
    invested: Decimal = ZERO
    balance: Decimal = ZERO
    waiting: Decimal = ZERO  # interest earned but not yet added
    realised: Decimal = ZERO
    credited: list[tuple[date, Decimal]] = field(default_factory=list)
    steps: list[AccountStep] = field(default_factory=list)

    @property
    def value(self) -> Decimal:
        return self.balance + self.waiting

    def on(self, day: date) -> tuple[Decimal, Decimal]:
        index = bisect_right([step.on for step in self.steps], day) - 1
        return (self.steps[index].invested, self.steps[index].value) if index >= 0 else (ZERO, ZERO)


def _month_end(day: date) -> date:
    return day + relativedelta(day=31)


def _apply(account: Account, move: Movement) -> None:
    if move.kind == "DEPOSIT":
        account.balance += move.amount
        account.invested += move.amount
    elif move.kind == "VALUE":
        account.balance, account.waiting = move.amount, ZERO
    else:
        before = account.value
        if move.amount - before > CENT:
            raise NotEnoughUnits(move.on, before, move.amount, move.entry_id)
        cost = account.invested * move.amount / before if before else ZERO
        account.invested -= cost
        account.realised += move.amount - cost
        account.balance -= move.amount
        if account.balance < 0:  # taking out everything also takes the interest that was waiting
            account.waiting = max(account.waiting + account.balance, ZERO)
            account.balance = ZERO


def replay_account(
    movements: Iterable[Movement],
    until: date,
    rates: RateHistory | None = None,
    rule: str = NONE,
    credit_months: tuple[int, ...] = (3,),
    closed_on: date | None = None,
    closed_for: Decimal = ZERO,
) -> Account:
    """Movements of one day count in the order: valuation, money in, money out."""
    order = {"VALUE": 0, "DEPOSIT": 1, "WITHDRAW": 2}
    by_day: dict[date, list[Movement]] = defaultdict(list)
    for move in sorted(movements, key=lambda item: (item.on, order[item.kind])):
        by_day[move.on].append(move)
    account = Account()
    if not by_day:
        return account
    days = sorted(by_day)
    last = min(until, closed_on) if closed_on else until

    month = days[0].replace(day=1)
    while month <= last:
        end = _month_end(month)
        in_month = [day for day in days if month <= day <= min(end, last)]
        counted = account.balance if rule == OPENING else None
        daily = ZERO
        since = month
        if rule == FROM_FIFTH and not any(day.day <= 5 for day in in_month):
            counted = account.balance
        for day in in_month:
            daily += account.balance * (day - since).days
            since = day
            for move in by_day[day]:
                _apply(account, move)
                if rule == OPENING and move.kind != "DEPOSIT":
                    counted = min(counted, account.balance)
            if rule == FROM_FIFTH:
                counted = account.balance if day.day <= 5 else min(counted, account.balance)
            account.steps.append(AccountStep(day, account.invested, account.value))
        if end <= last and rule != NONE:
            rate = rates.on(month)
            if rule == DAILY:
                daily += account.balance * ((end - since).days + 1)
                account.waiting += daily * rate / 365
            else:
                account.waiting += counted * rate / 12
            if end.month in credit_months and account.waiting:
                account.credited.append((end, account.waiting))
                account.balance += account.waiting
                account.waiting = ZERO
            account.steps.append(AccountStep(end, account.invested, account.value))
        month = end + timedelta(days=1)

    if closed_on and closed_on <= until:
        account.realised += closed_for - account.invested
        account.invested = account.balance = account.waiting = ZERO
        account.steps.append(AccountStep(closed_on, ZERO, ZERO))
    return account
