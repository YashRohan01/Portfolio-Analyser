"""An interest rate that can change over time."""

from bisect import bisect_right
from collections.abc import Iterable
from datetime import date
from decimal import Decimal


class RateHistory:
    """Rates in percent a year. On the same date, the later one in the list wins."""

    def __init__(self, points: Iterable[tuple[date, Decimal]]):
        ordered = sorted(dict(points).items())
        self._dates = [day for day, _ in ordered]
        self._rates = [rate for _, rate in ordered]

    def on(self, day: date) -> Decimal:
        """The rate as a fraction: 0.071 for 7.1%. Before the first known rate, that first rate."""
        if not self._dates:
            return Decimal(0)
        return self._rates[max(bisect_right(self._dates, day) - 1, 0)] / 100
