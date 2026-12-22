"""The price of things without a daily quote: gold, silver, bonds, NPS units, unlisted shares.

The user knows the price on some days: when buying, when selling, and whenever they enter one. Between
those days it is estimated in one of three ways:
- with the world price, which moves the last known price up or down by the same percentage
- toward the face value, for a bond that will be paid back on a known day
- otherwise it stays as it was
"""

from collections.abc import Iterable
from datetime import date
from decimal import Decimal

from app.calculations.ledger import Ledger
from app.calculations.price_series import PriceSeries
from app.calculations.rates import RateHistory
from app.calculations.schedule import occurrence


class EstimatedPrices:
    def __init__(
        self,
        known: Iterable[tuple[date, Decimal]],
        world: PriceSeries | None = None,
        redemption: tuple[date, Decimal] | None = None,
    ):
        self._known = PriceSeries(known)
        self._world = world
        self._redemption = redemption

    def on_or_before(self, day: date) -> tuple[date, Decimal] | None:
        found = self._known.on_or_before(day)
        if found is None:
            return None
        known_on, price = found
        if self._redemption:
            return self._toward_face(day, known_on, price)
        if self._world:
            then, now = self._world.on_or_before(known_on), self._world.on_or_before(day)
            if then and now and now[0] > known_on:
                return now[0], price * now[1] / then[1]
        return found

    def _toward_face(self, day: date, known_on: date, price: Decimal) -> tuple[date, Decimal]:
        matures, face = self._redemption
        if day >= matures:
            return matures, face
        total = (matures - known_on).days
        return day, price + (face - price) * (day - known_on).days / total


def coupon_dates(maturity: date, times_a_year: int, after: date, until: date) -> list[date]:
    """Interest dates, counted back from maturity."""
    if not times_a_year:
        return []
    result, index = [], 0
    while (day := occurrence(maturity, 12 // times_a_year, "MONTH", -index)) > after:
        if day <= until:
            result.append(day)
        index += 1
    return result[::-1]


def coupons(
    ledger: Ledger, face: Decimal, rates: RateHistory, times_a_year: int, maturity: date, until: date
) -> list[tuple[date, Decimal]]:
    """Interest received: units held just before each interest date x face value x rate."""
    if not ledger.steps:
        return []
    result = []
    for day in coupon_dates(maturity, times_a_year, ledger.steps[0].on, until):
        units = next((step.units for step in reversed(ledger.steps) if step.on < day), Decimal(0))
        if units:
            result.append((day, units * face * rates.on(day) / times_a_year))
    return result
