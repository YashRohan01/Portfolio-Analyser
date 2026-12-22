"""Yearly returns."""

from collections.abc import Iterable
from datetime import date

Flow = tuple[date, float]

# Yearly figures from a few weeks of data are noise: +2% in a week would read as +180%.
MIN_DAYS = 30


def xirr(flows: Iterable[Flow]) -> float | None:
    """The yearly return that explains the cash flows: money put in is negative, money back positive.

    None when there is no meaningful answer, for example when nothing came back.
    """
    flows = sorted((day, float(amount)) for day, amount in flows if amount)
    if not flows or (flows[-1][0] - flows[0][0]).days < MIN_DAYS:
        return None
    if all(amount > 0 for _, amount in flows) or all(amount < 0 for _, amount in flows):
        return None
    start = flows[0][0]
    timed = [((day - start).days / 365.0, amount) for day, amount in flows]

    def net_value(rate: float) -> float:
        return sum(amount * (1 + rate) ** -years for years, amount in timed)

    low, high = -0.99, 1.0
    while net_value(high) > 0 and high < 1e6:
        high *= 4
    if net_value(low) * net_value(high) > 0:
        return None
    low_is_positive = net_value(low) > 0
    for _ in range(200):
        middle = (low + high) / 2
        if (net_value(middle) > 0) == low_is_positive:
            low = middle
        else:
            high = middle
        if high - low < 1e-9:
            break
    return (low + high) / 2


def yearly_return(cost: float, value: float, days: int) -> float | None:
    """Compound yearly return of a single purchase."""
    if cost <= 0 or value <= 0 or days < MIN_DAYS:
        return None
    return (value / cost) ** (365.0 / days) - 1
