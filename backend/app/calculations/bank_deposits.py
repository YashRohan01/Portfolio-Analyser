"""Interest on fixed and recurring deposits the way banks work it out.

One rule for every bank: the time is cut into quarters, and each quarter earns interest for its actual days, which
is rounded to the nearest rupee and added to the money. The days after the last full quarter earn simple interest.
"""

from bisect import bisect_left
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import ROUND_HALF_UP, Decimal
from functools import cached_property

from app.calculations.deposits import Closing, Payout
from app.calculations.schedule import occurrences

ZERO = Decimal(0)
ONE = Decimal(1)


def years_between(begin: date, end: date) -> Decimal:
    """The part of a year between two dates. A day in a leap year is one of 366, so both sides of a new year differ."""
    total = ZERO
    while begin < end:
        following = date(begin.year + 1, 1, 1)
        until = min(end, following)
        total += Decimal((until - begin).days) / (following - date(begin.year, 1, 1)).days
        begin = until
    return total


@dataclass(frozen=True)
class Step:
    """One quarter, or the days left after the last one."""

    begin: date
    end: date
    opening: Decimal
    added: Decimal  # instalments paid in it
    interest: Decimal
    closing: Decimal


@dataclass(frozen=True)
class Stated:
    """Figures from the user's own receipt. They win over the calculation."""

    current: tuple[date, Decimal] | None = None
    maturity: Decimal | None = None


@dataclass
class BankDeposit:
    cash_in: list[tuple[date, Decimal]]  # one amount, or an instalment every month
    rate: Decimal  # as a fraction
    start: date
    maturity: date
    compounding: int = 4  # times a year, 0 for simple interest
    payout: int = 0  # times a year, 0 when all interest is paid at maturity
    closing: Closing | None = None
    stated: Stated = field(default_factory=Stated)

    def __post_init__(self):
        if self.closing:
            self.cash_in = [item for item in self.cash_in if item[0] < self.closing.on]

    # ---------- The calculation ----------

    def _times(self) -> int:
        """How often a year interest is added or paid."""
        if self.payout:
            return self.payout
        return self.compounding

    def _paid_factor(self) -> Decimal:
        """Interest paid monthly is a little less than a third of the quarter's, and yearly a little more than four."""
        if not self.payout or not self.compounding or not self.rate or self.payout == self.compounding:
            return ONE
        growth = (ONE + self.rate / self.compounding) ** (Decimal(self.compounding) / self.payout)
        return (growth - 1) / (self.rate / self.payout)

    def _earned(self, opening: Decimal, begin: date, until: date, whole: bool) -> Decimal:
        years = opening * years_between(begin, until)
        years += sum((amount * years_between(on, until) for on, amount in self.cash_in if begin <= on < until), ZERO)
        return years * self.rate * (self._paid_factor() if whole else ONE)

    @cached_property
    def _periods(self) -> list[tuple[date, date, bool]]:
        """(from, to, whether it is a full one)"""
        times = self._times()
        marks = [day for _, day in occurrences(self.start, 12 // times, "MONTH", self.maturity, 1)] if times else []
        periods = [(begin, end, True) for begin, end in zip([self.start, *marks], marks, strict=False)]
        last = marks[-1] if marks else self.start
        return periods if last == self.maturity else [*periods, (last, self.maturity, False)]

    @cached_property
    def steps(self) -> list[Step]:
        result, balance = [], ZERO
        for begin, end, whole in self._periods:
            added = sum((amount for on, amount in self.cash_in if begin <= on < end), ZERO)
            interest = self._earned(balance, begin, end, whole).quantize(ONE, ROUND_HALF_UP)
            closing = balance + added + (ZERO if self.payout else interest)
            result.append(Step(begin, end, balance, added, interest, closing))
            balance = closing
        return result

    def _index(self, day: date) -> int:
        """The period that a day belongs to. The last day of one is still part of it."""
        return min(max(bisect_left([step.end for step in self.steps], day), 0), len(self.steps) - 1)

    def calculated(self, day: date) -> Decimal:
        """The balance by the rule alone, with the interest earned since it was last added."""
        day = min(day, self.maturity)
        index = self._index(day)
        step, (begin, _, whole) = self.steps[index], self._periods[index]
        if day == step.end:
            return step.closing + sum((amount for on, amount in self.cash_in if on == day), ZERO)
        inside = sum((amount for on, amount in self.cash_in if begin <= on <= day), ZERO)
        return step.opening + inside + self._earned(step.opening, begin, day, whole)

    # ---------- With the user's own figures ----------

    def _paid_in(self, day: date) -> Decimal:
        return sum((amount for on, amount in self.cash_in if on <= day), ZERO)

    def _interest(self, day: date) -> Decimal:
        return self.calculated(day) - self._paid_in(day)

    @cached_property
    def _anchors(self) -> list[tuple[date, Decimal]]:
        """Days on which the interest so far is known, in order."""
        known = [(self.start, ZERO)]
        if self.stated.current:
            on, amount = self.stated.current
            known.append((on, amount - self._paid_in(on)))
        if self.stated.maturity is not None:
            known.append((self.maturity, self.stated.maturity - self._paid_in(self.maturity)))
        return known

    def worth(self, day: date) -> Decimal:
        """The interest keeps the pace of the calculation, but passes through every figure the user gave."""
        day = min(day, self.maturity)
        if self.payout or len(self._anchors) == 1:
            return self.calculated(day)
        after = next((index for index, (on, _) in enumerate(self._anchors) if on >= day), None)
        if after == 0:
            return self.calculated(day)
        begin, known = self._anchors[after - 1 if after else -1]
        since = self._interest(day) - self._interest(begin)
        if after is None:
            # Past the last known figure, a balance that is 1% higher also earns 1% more
            pace = (known + self._paid_in(begin)) / self.calculated(begin)
            return self._paid_in(day) + known + since * pace
        end, target = self._anchors[after]
        whole = self._interest(end) - self._interest(begin)
        progress = since / whole if whole else Decimal((day - begin).days) / (end - begin).days
        return self._paid_in(day) + known + (target - known) * progress

    # ---------- What the rest of the app asks of a deposit ----------

    @property
    def maturity_value(self) -> Decimal:
        return self.worth(self.maturity)

    def value_on(self, day: date) -> Decimal:
        if day < self.start or (self.closing and day >= self.closing.on):
            return ZERO
        return self.worth(day)

    def payouts(self, until: date) -> list[Payout]:
        if not self.payout:
            return []
        if self.closing:
            until = min(until, self.closing.on)
        return [Payout(step.end, step.interest) for step in self.steps if step.end <= until]

    def next_payout(self, after: date) -> Payout | None:
        if not self.payout:
            return None
        return next((Payout(step.end, step.interest) for step in self.steps if step.end > after), None)

    def next_instalment(self, after: date) -> date | None:
        return next((on for on, _ in self.cash_in if on > after), None)


def monthly(amount: Decimal, start: date, maturity: date) -> list[tuple[date, Decimal]]:
    """The instalments of a recurring deposit: one a month, the last one a month before maturity."""
    return [(day, amount) for _, day in occurrences(start, 1, "MONTH", maturity - timedelta(days=1))]
