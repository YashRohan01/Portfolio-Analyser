"""Splits, bonuses and dividends.

Prices are stored in today's shares, so trades are converted to today's shares too: 10 shares bought
before a 1:5 split count as 50 at a fifth of the price. The money paid stays the same.
"""

from bisect import bisect_left
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.calculations.ledger import Ledger


def split_factor(splits: dict[date, Decimal], traded_on: date) -> Decimal:
    """How many of today's shares one share of that day has become.

    A share bought on the day a split takes effect is already a new share.
    """
    factor = Decimal(1)
    for ex_date, ratio in splits.items():
        if ex_date > traded_on:
            factor *= ratio
    return factor


@dataclass(frozen=True)
class Dividend:
    on: date
    per_share: Decimal
    shares: Decimal

    @property
    def amount(self) -> Decimal:
        return self.per_share * self.shares


def dividends_received(ledger: Ledger, dividends: dict[date, Decimal], until: date) -> list[Dividend]:
    """What each dividend paid. Only shares held before the ex-dividend date count."""
    dates = [step.on for step in ledger.steps]
    received = []
    for ex_date, per_share in sorted(dividends.items()):
        index = bisect_left(dates, ex_date) - 1
        if index >= 0 and ledger.steps[index].units > 0 and ex_date <= until:
            received.append(Dividend(ex_date, per_share, ledger.steps[index].units))
    return received
