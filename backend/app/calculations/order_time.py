"""Works out at what time of the day somebody's orders run, from what they paid on a few days."""

from dataclasses import dataclass
from datetime import date, time
from decimal import Decimal

STEP = 5  # minutes
OPENS, CLOSES = 9 * 60 + 15, 15 * 60 + 30
TOLERANCE = Decimal("0.0002")  # brokers show an average, rounded to paise
PAISA = Decimal("0.01")


@dataclass(frozen=True)
class Bar:
    """What was paid between this time and the next bar."""

    at: time
    open: Decimal
    low: Decimal
    high: Decimal


@dataclass(frozen=True)
class Order:
    on: date
    price: Decimal
    bars: list[Bar]  # of that day, oldest first

    @property
    def low(self) -> Decimal:
        return min(bar.low for bar in self.bars)

    @property
    def high(self) -> Decimal:
        return max(bar.high for bar in self.bars)

    @property
    def was_reached(self) -> bool:
        return _is_in(self.price, self.low, self.high)

    def bar_at(self, minute: int) -> Bar | None:
        """The one that covers this minute. An hour is one bar where nothing finer is known."""
        return next((bar for bar in reversed(self.bars) if minutes(bar.at) <= minute), None)


@dataclass(frozen=True)
class Window:
    """A stretch of the day in which every order could have run."""

    since: time
    until: time
    time: time  # where the prices fit best
    distance: Decimal  # how far they are off there, for sorting


def minutes(at: time) -> int:
    return at.hour * 60 + at.minute


def _clock(minute: int) -> time:
    return time(minute // 60, minute % 60)


def _is_in(price: Decimal, low: Decimal, high: Decimal) -> bool:
    room = max(PAISA, price * TOLERANCE)
    return low - room <= price <= high + room


def find(orders: list[Order]) -> list[Window]:
    """The stretches that fit all orders, the best first. Empty if there is none.

    Orders don't run at the very same minute each time, so if nothing fits exactly, five minutes earlier or
    later count too.
    """
    return _windows(orders, slack=0) or _windows(orders, slack=STEP)


def _windows(orders: list[Order], slack: int) -> list[Window]:
    fitting = {
        minute: distance
        for minute in range(OPENS, CLOSES, STEP)
        if (distance := _distance(orders, minute, slack)) is not None
    }
    groups: list[list[int]] = []
    for minute in fitting:
        if groups and minute - groups[-1][-1] == STEP:
            groups[-1].append(minute)
        else:
            groups.append([minute])
    windows = []
    for group in groups:
        best = min(fitting[minute] for minute in group)
        same = [minute for minute in group if fitting[minute] == best]
        windows.append(Window(_clock(group[0]), _clock(group[-1] + STEP), _clock(same[len(same) // 2]), best))
    return sorted(windows, key=lambda window: window.distance)


def _distance(orders: list[Order], minute: int, slack: int) -> Decimal | None:
    """How far the prices are from the middle of what was paid then. None if one of them doesn't fit."""
    total = Decimal(0)
    for order in orders:
        nearby = [order.bar_at(at) for at in {minute, max(minute - slack, OPENS), min(minute + slack, CLOSES - STEP)}]
        fits = [bar for bar in nearby if bar and _is_in(order.price, bar.low, bar.high)]
        if not fits:
            return None
        total += min(abs(order.price - (bar.low + bar.high) / 2) for bar in fits) / order.price
    return total
