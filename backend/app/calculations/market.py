"""What a fund or share did in the past, from its daily prices alone."""

from collections.abc import Iterator, Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal
from statistics import fmean, stdev

from dateutil.relativedelta import relativedelta

from app.calculations.price_series import PriceSeries
from app.calculations.returns import xirr, yearly_return

PERIODS = {
    "1M": relativedelta(months=1),
    "3M": relativedelta(months=3),
    "6M": relativedelta(months=6),
    "1Y": relativedelta(years=1),
    "3Y": relativedelta(years=3),
    "5Y": relativedelta(years=5),
    "10Y": relativedelta(years=10),
}
YEAR = timedelta(days=365)
RATIO_MONTHS = 36
MIN_RATIO_MONTHS = 24
RISK_FREE = 0.065  # a year, about what a one-year government treasury bill pays


@dataclass(frozen=True)
class Change:
    period: str
    since: date
    ratio: float
    yearly: float | None  # only from a year on


def _change(prices: PriceSeries, period: str, start: tuple[date, Decimal]) -> Change:
    since, first = start
    days = (prices.last_date - since).days
    last = prices.prices[-1]
    yearly = yearly_return(float(first), float(last), days) if days >= YEAR.days else None
    return Change(period, since, float(last / first) - 1, yearly)


def changes(prices: PriceSeries) -> list[Change]:
    """The last day, each usual period that the prices cover, and everything since the first price."""
    if len(prices.dates) < 2:
        return []
    result = [_change(prices, "1D", (prices.dates[-2], prices.prices[-2]))]
    for period, length in PERIODS.items():
        start = prices.on_or_before(prices.last_date - length)
        if start:
            result.append(_change(prices, period, start))
    return [*result, _change(prices, "ALL", (prices.first_date, prices.prices[0]))]


def points(
    prices: PriceSeries, since: date | None = None, until: date | None = None, limit: int = 260
) -> list[tuple[date, Decimal]]:
    """At most about `limit` prices for a graph. The ends, the highest and the lowest are always among them."""
    inside = [
        (day, price)
        for day, price in zip(prices.dates, prices.prices, strict=True)
        if (since is None or day >= since) and (until is None or day <= until)
    ]
    if len(inside) <= limit:
        return inside
    step = -(-len(inside) // limit)
    kept = set(range(0, len(inside), step)) | {len(inside) - 1}
    order = range(len(inside))
    kept |= {min(order, key=lambda index: inside[index][1]), max(order, key=lambda index: inside[index][1])}
    return [inside[index] for index in sorted(kept)]


@dataclass(frozen=True)
class Risk:
    """From monthly returns. Alpha and beta need an index to compare with."""

    months: int
    volatility: float
    sharpe: float | None
    sortino: float | None
    deepest_fall: float
    beta: float | None = None
    alpha: float | None = None


def _month_ends(last: date, months: int) -> list[date]:
    return [last - relativedelta(months=count) for count in range(months, -1, -1)]


def _returns(prices: PriceSeries, days: Sequence[date]) -> list[float]:
    values = [float(prices.on_or_before(day)[1]) for day in days]
    return [after / before - 1 for before, after in zip(values, values[1:], strict=False)]


def risk(prices: PriceSeries, index: PriceSeries | None = None) -> Risk | None:
    """Over the last three years, or two if there is no more. With less, the figures say little."""
    if not prices:
        return None
    last = prices.last_date
    months = next(
        (count for count in range(RATIO_MONTHS, MIN_RATIO_MONTHS - 1, -1) if _covers(prices, last, count)), None
    )
    if months is None:
        return None
    days = _month_ends(last, months)
    own = _returns(prices, days)
    volatility = stdev(own) * 12**0.5
    extra = fmean(own) * 12 - RISK_FREE
    downside = (fmean(min(value - RISK_FREE / 12, 0) ** 2 for value in own) * 12) ** 0.5
    beta = alpha = None
    if index and _covers(index, last, months):
        market = _returns(index, days)
        spread = stdev(market) ** 2
        if spread:
            mean, market_mean = fmean(own), fmean(market)
            covariance = sum((a - mean) * (b - market_mean) for a, b in zip(own, market, strict=True)) / (len(own) - 1)
            beta = covariance / spread
            alpha = extra - beta * (market_mean * 12 - RISK_FREE)
    return Risk(
        months=months,
        volatility=volatility,
        sharpe=extra / volatility if volatility > 1e-6 else None,
        sortino=extra / downside if downside > 1e-6 else None,
        deepest_fall=_deepest_fall(prices, days[0]),
        beta=beta,
        alpha=alpha,
    )


def _covers(prices: PriceSeries, last: date, months: int) -> bool:
    return prices.first_date <= last - relativedelta(months=months)


def _deepest_fall(prices: PriceSeries, since: date) -> float:
    high, worst = 0.0, 0.0
    for day, price in zip(prices.dates, prices.prices, strict=True):
        if day < since:
            continue
        high = max(high, float(price))
        worst = max(worst, 1 - float(price) / high)
    return worst


@dataclass(frozen=True)
class WhatIf:
    invested: Decimal
    value: Decimal
    since: date
    yearly: float | None


def _purchase_days(last: date, years: int, monthly: bool) -> Iterator[date]:
    start = last - relativedelta(years=years)
    yield from (start + relativedelta(months=count) for count in range(years * 12 if monthly else 1))


def what_if(prices: PriceSeries, amount: Decimal, years: int, monthly: bool) -> WhatIf | None:
    """What money invested some years ago would be worth now. None if there are no prices that old."""
    if not prices or prices.first_date > prices.last_date - relativedelta(years=years):
        return None
    days = list(_purchase_days(prices.last_date, years, monthly))
    units = sum((amount / prices.on_or_after(day)[1] for day in days), Decimal(0))
    value = units * prices.prices[-1]
    flows = [(day, -float(amount)) for day in days]
    return WhatIf(amount * len(days), value, days[0], xirr([*flows, (prices.last_date, float(value))]))
