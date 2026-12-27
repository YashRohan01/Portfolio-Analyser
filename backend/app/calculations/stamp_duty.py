"""Stamp duty on buying mutual fund units.

Since 1 July 2020, 0.005% of what is invested goes to the state (section 9A of the Indian Stamp Act). The fund house
takes it out of the money paid, so ₹3,000 invests ₹2,999.85 and ₹0.15 is the duty. Sales pay none.

The same sums are in frontend/src/lib/stampDuty.ts.
"""

from datetime import date
from decimal import ROUND_HALF_UP, Decimal

RATE = Decimal("0.00005")
SINCE = date(2020, 7, 1)
PAISA = Decimal("0.01")


def _duty(exact: Decimal, on: date) -> Decimal:
    return exact.quantize(PAISA, ROUND_HALF_UP) if on >= SINCE else Decimal(0)


def within(paid: Decimal, on: date) -> Decimal:
    """The duty that is part of a payment. `on` is the day the units are bought."""
    return _duty(paid * RATE / (1 + RATE), on)


def on_top(invested: Decimal, on: date) -> Decimal:
    """The duty that has to be paid as well when this much is invested."""
    return _duty(invested * RATE, on)
