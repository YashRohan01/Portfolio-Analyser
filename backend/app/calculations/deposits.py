"""Money placed for a fixed time: one amount (FD, NSC, bonds paid at par) or one every month (RD).

Both answer the same questions: what was it worth on a day, what did it pay out, and what will it be worth
at maturity.
"""

from bisect import bisect_right
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal
from functools import cached_property
from typing import Protocol

from app.calculations.rates import RateHistory
from app.calculations.schedule import occurrence, occurrences

ZERO = Decimal(0)
ONE = Decimal(1)
YEAR = Decimal(365)


@dataclass(frozen=True)
class Closing:
    on: date
    amount: Decimal  # money received


@dataclass(frozen=True)
class Payout:
    on: date
    amount: Decimal


@dataclass
class FixedDeposit:
    principal: Decimal
    rates: RateHistory
    start: date
    maturity: date
    compounding: int = 4  # times a year, 0 for simple interest
    payout: int = 0  # times a year, 0 when all interest is paid at maturity
    calendar: bool = False  # pays on fixed dates such as 1 January and 1 July, not on its own anniversaries
    multiple: Decimal | None = None  # KVP pays exactly twice the money
    closing: Closing | None = None

    @property
    def cash_in(self) -> list[tuple[date, Decimal]]:
        return [(self.start, self.principal)]

    @cached_property
    def _periods(self) -> list[tuple[date, date, Decimal]]:
        """(from, to, interest) of every payout until maturity."""
        if not self.payout:
            return []
        months = 12 // self.payout
        if self.calendar:
            first = date(self.start.year, 1, 1)
            marks = [day for _, day in occurrences(first, months, "MONTH", self.maturity) if day > self.start]
        else:
            marks = [day for _, day in occurrences(self.start, months, "MONTH", self.maturity, first_index=1)]
        if not marks or marks[-1] < self.maturity:
            marks.append(self.maturity)
        result, begin = [], self.start
        for index, end in enumerate(marks):
            whole = end == (
                occurrence(begin, months, "MONTH", 1)
                if self.calendar
                else occurrence(self.start, months, "MONTH", index + 1)
            )
            result.append((begin, end, self._interest(begin, end, whole)))
            begin = end
        return result

    def _interest(self, begin: date, end: date, whole: bool) -> Decimal:
        rate = self.rates.on(begin)
        if not whole:
            return self.principal * rate * (end - begin).days / YEAR
        if not self.compounding:
            return self.principal * rate / self.payout
        # Interest earned between two payouts also earns interest, and a monthly payout is a little lower
        growth = (ONE + rate / self.compounding) ** (Decimal(self.compounding) / self.payout)
        return self.principal * (growth - 1)

    def payouts(self, until: date) -> list[Payout]:
        if self.closing:
            until = min(until, self.closing.on)
        return [Payout(end, interest) for _, end, interest in self._periods if end <= until]

    def next_payout(self, after: date) -> Payout | None:
        return next((Payout(end, interest) for _, end, interest in self._periods if end > after), None)

    def value_on(self, day: date) -> Decimal:
        if day < self.start or (self.closing and day >= self.closing.on):
            return ZERO
        return self.worth(min(day, self.maturity))

    def worth(self, day: date) -> Decimal:
        if self.payout:
            for begin, end, interest in self._periods:
                if begin <= day < end:
                    return self.principal + interest * (day - begin).days / (end - begin).days
            return self.principal
        value = self._grown(day)
        if self.multiple:
            most = self.principal * self.multiple
            return most if day >= self.maturity else min(value, most)
        return value

    def _grown(self, day: date) -> Decimal:
        rate = self.rates.on(self.start)
        if not self.compounding:
            return self.principal * (1 + rate * (day - self.start).days / YEAR)
        # Whole periods compound. The days left over earn simple interest, as banks do.
        marks = occurrences(self.start, 12 // self.compounding, "MONTH", day)
        count, last = marks[-1]
        return self.principal * (1 + rate / self.compounding) ** count * (1 + rate * (day - last).days / YEAR)

    @property
    def maturity_value(self) -> Decimal:
        return self.worth(self.maturity)


@dataclass
class RecurringDeposit:
    instalment: Decimal
    rates: RateHistory
    start: date
    maturity: date
    compounding: int = 4
    closing: Closing | None = None

    @cached_property
    def dates(self) -> list[date]:
        """One instalment a month, the last one a month before maturity."""
        every = [day for _, day in occurrences(self.start, 1, "MONTH", self.maturity) if day < self.maturity]
        return [day for day in every if not self.closing or day < self.closing.on]

    @property
    def cash_in(self) -> list[tuple[date, Decimal]]:
        return [(day, self.instalment) for day in self.dates]

    def payouts(self, until: date) -> list[Payout]:
        return []

    def next_payout(self, after: date) -> Payout | None:
        return None

    def next_instalment(self, after: date) -> date | None:
        return next((day for day in self.dates if day > after), None)

    def value_on(self, day: date) -> Decimal:
        if day < self.start or (self.closing and day >= self.closing.on):
            return ZERO
        return self.worth(min(day, self.maturity))

    def worth(self, day: date) -> Decimal:
        """The formula banks use: each instalment earns quarterly compounding for the months it was in."""
        count = bisect_right(self.dates, day)
        index = bisect_right(self.dates, day) - 1
        last = self.dates[index]
        following = occurrence(self.start, 1, "MONTH", index + 1)
        passed = Decimal((day - last).days) / (following - last).days  # part of a month
        rate = self.rates.on(self.start)
        if not rate:
            return self.instalment * count
        if not self.compounding:
            months = count * passed + Decimal(count * (count - 1)) / 2
            return self.instalment * (count + months * rate / 12)
        growth = (ONE + rate / self.compounding) ** (Decimal(self.compounding) / 12)  # of one month
        return self.instalment * growth**passed * (growth**count - 1) / (growth - 1)

    @property
    def maturity_value(self) -> Decimal:
        return self.worth(self.maturity)


@dataclass
class Balance:
    """Cost, value, sales gain and cash flows of a deposit up to today."""

    invested: Decimal
    value: Decimal
    realised: Decimal
    payouts: list[Payout] = field(default_factory=list)


class Deposit(Protocol):
    """What every kind of deposit can answer, however its interest is worked out."""

    closing: Closing | None

    @property
    def cash_in(self) -> list[tuple[date, Decimal]]: ...
    def value_on(self, day: date) -> Decimal: ...
    def payouts(self, until: date) -> list[Payout]: ...


def balance(deposit: Deposit, day: date) -> Balance:
    paid = sum((amount for on, amount in deposit.cash_in if on <= day), ZERO)
    closed = deposit.closing is not None and deposit.closing.on <= day
    return Balance(
        invested=ZERO if closed else paid,
        value=deposit.value_on(day),
        realised=deposit.closing.amount - paid if closed else ZERO,
        payouts=deposit.payouts(day),
    )
