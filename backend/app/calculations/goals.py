"""Whether money put aside for a goal is enough: what it can become by a date, next to what is needed then.

These are estimates, so they are worked out with ordinary numbers and not with exact decimals. Rates are yearly, as
0.1 for 10%. Money that comes in every month counts at the end of its month.
"""

from bisect import bisect_right
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from datetime import date
from statistics import median

from dateutil.relativedelta import relativedelta

from app.calculations.price_series import PriceSeries

DAYS_IN_YEAR = 365.25
DAYS_IN_MONTH = DAYS_IN_YEAR / 12

ON_TRACK, NEARLY, BEHIND = "ON_TRACK", "NEARLY", "BEHIND"
NEARLY_FROM = 0.9
CLOSE_ENOUGH = 0.999999  # the sums are not exact to the last paisa


def _whole_months(start: date, end: date) -> int:
    step = relativedelta(end, start)
    return max(0, step.years * 12 + step.months)


def years_between(start: date, end: date) -> float:
    """Whole months count as twelfths of a year, so 5 years are exactly 5."""
    if end <= start:
        return 0.0
    months = _whole_months(start, end)
    return months / 12 + (end - (start + relativedelta(months=months))).days / DAYS_IN_YEAR


def grown(amount: float, rate: float, start: date, end: date) -> float:
    return amount * (1 + rate) ** years_between(start, end)


def _of_monthly(rate: float, months: int) -> float:
    """What 1 rupee at the end of each month has become after the last one."""
    monthly = (1 + rate) ** (1 / 12) - 1
    return months if abs(monthly) < 1e-12 else ((1 + monthly) ** months - 1) / monthly


@dataclass(frozen=True)
class Lump:
    """Money that is there today."""

    amount: float
    rate: float
    start: date

    def worth(self, day: date) -> float:
        return grown(self.amount, self.rate, self.start, day)


@dataclass(frozen=True)
class Monthly:
    """The same amount every month, up to `until` if it ends."""

    amount: float
    rate: float
    start: date
    until: date | None = None

    def worth(self, day: date) -> float:
        last = min(day, self.until or day)
        months = _whole_months(self.start, last)
        paid = self.amount * _of_monthly(self.rate, months)
        return grown(paid, self.rate, self.start + relativedelta(months=months), day)


@dataclass(frozen=True)
class Fixed:
    """A deposit with an agreed rate. After its maturity the money grows at `rate`."""

    value_on: Callable[[date], float]
    maturity: date
    rate: float
    start: date

    def worth(self, day: date) -> float:
        if day < self.maturity:
            return self.value_on(day)
        return grown(self.value_on(self.maturity), self.rate, max(self.maturity, self.start), day)


Piece = Lump | Monthly | Fixed


def total(pieces: Sequence[Piece], day: date) -> float:
    return sum(piece.worth(day) for piece in pieces)


@dataclass(frozen=True)
class Target:
    """An amount in the money of `priced_on`, and how much prices rise a year."""

    amount: float
    inflation: float
    priced_on: date

    def on(self, day: date) -> float:
        return grown(self.amount, self.inflation, self.priced_on, day)


def status_of(expected: float, target: float) -> str:
    ratio = expected / target
    if ratio >= CLOSE_ENOUGH:
        return ON_TRACK
    return NEARLY if ratio >= NEARLY_FROM else BEHIND


def more_each_month(missing: float, rate: float, start: date, end: date) -> float | None:
    """What has to be added every month to close a gap. None if less than a month is left."""
    months = _whole_months(start, end)
    if not months:
        return None
    last = start + relativedelta(months=months)
    return max(0.0, missing) / grown(_of_monthly(rate, months), rate, last, end)


def later_date(pieces: Sequence[Piece], target: Target, day: date, latest: date) -> date | None:
    """The first month after `day` in which the same money is enough. None if that is never before `latest`."""

    def is_enough(months: int) -> bool:
        then = day + relativedelta(months=months)
        return total(pieces, then) >= target.on(then) * CLOSE_ENOUGH

    most = _whole_months(day, latest)
    year = next((months for months in range(12, most + 12, 12) if is_enough(min(months, most))), None)
    if year is None:
        return None
    months = next(months for months in range(year - 11, year + 1) if is_enough(min(months, most)))
    return day + relativedelta(months=min(months, most))


@dataclass(frozen=True)
class PastReturns:
    low: float
    middle: float
    high: float
    periods: int
    since: date


def past_returns(prices: PriceSeries, years: int) -> PastReturns | None:
    """What a year brought on average in every period of this length, one starting each month."""
    if not prices:
        return None
    found, months = [], 0
    while (start := prices.first_date + relativedelta(months=months)) + relativedelta(years=years) <= prices.last_date:
        first = prices.prices[bisect_right(prices.dates, start) - 1]
        last = prices.prices[bisect_right(prices.dates, start + relativedelta(years=years)) - 1]
        found.append(float(last / first) ** (1 / years) - 1)
        months += 1
    if not found:
        return None
    return PastReturns(min(found), median(found), max(found), len(found), prices.first_date)


def each_month(amount: float, count: int, unit: str, skips_weekends: bool = False) -> float:
    """What a payment every `count` days, weeks, months or years comes to in a month."""
    times = {"DAY": DAYS_IN_MONTH, "WEEK": DAYS_IN_MONTH / 7, "MONTH": 1, "YEAR": 1 / 12}[unit] / count
    return amount * times * (5 / 7 if skips_weekends else 1)
