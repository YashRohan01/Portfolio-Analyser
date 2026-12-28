"""A price history that can be looked up by date."""

from bisect import bisect_left, bisect_right
from collections.abc import Iterable
from datetime import date
from decimal import Decimal


class PriceSeries:
    """Prices sorted oldest first, with one price per date."""

    def __init__(self, points: Iterable[tuple[date, Decimal]]):
        ordered = sorted(dict(points).items())
        self.dates = [day for day, _ in ordered]
        self.prices = [price for _, price in ordered]

    def __bool__(self) -> bool:
        return bool(self.dates)

    @property
    def first_date(self) -> date | None:
        return self.dates[0] if self.dates else None

    @property
    def last_date(self) -> date | None:
        return self.dates[-1] if self.dates else None

    def on_or_after(self, day: date) -> tuple[date, Decimal] | None:
        """The price a purchase gets: that day's, or the next one after a holiday."""
        index = bisect_left(self.dates, day)
        return (self.dates[index], self.prices[index]) if index < len(self.dates) else None

    def on_or_before(self, day: date) -> tuple[date, Decimal] | None:
        """What something was worth on a day: the last known price."""
        index = bisect_right(self.dates, day) - 1
        return (self.dates[index], self.prices[index]) if index >= 0 else None

    def with_points(self, points: Iterable[tuple[date, Decimal]]) -> "PriceSeries":
        """With extra points added where a date is missing. Most often none is, and a history has thousands of days."""
        missing = {day: price for day, price in points if (known := self.on_or_before(day)) is None or known[0] != day}
        if not missing:
            return self
        return PriceSeries([*missing.items(), *zip(self.dates, self.prices, strict=True)])
