"""What a traded holding cost and was worth on any day, from its ledger and price history."""

from bisect import bisect_right
from datetime import date
from decimal import Decimal

from app.calculations.ledger import Ledger
from app.calculations.price_series import PriceSeries


class HoldingHistory:
    def __init__(self, ledger: Ledger, prices: PriceSeries):
        self._steps = ledger.steps
        self._dates = [step.on for step in ledger.steps]
        self._prices = prices

    def on(self, day: date) -> tuple[Decimal, Decimal]:
        """(cost, value). Without a price for the day, the holding is worth what it cost."""
        index = bisect_right(self._dates, day) - 1
        if index < 0:
            return Decimal(0), Decimal(0)
        step = self._steps[index]
        found = self._prices.on_or_before(day)
        return step.cost, step.units * found[1] if found else step.cost
