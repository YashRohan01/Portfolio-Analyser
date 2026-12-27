"""The entry load of old SIPs.

Until August 2009, fund houses sold units above the NAV. The difference, usually 2.25%, was the entry load. SEBI ended
it for new purchases on 1 August 2009, but a SIP that had begun before kept paying it until 15 April 2019. So ₹2,000 at
a NAV of 40 bought 2,000 / 40.90 units, and the statement still says ₹2,000 invested.

The same sums are in frontend/src/lib/entryLoad.ts.
"""

from datetime import date
from decimal import Decimal

BEGUN_BEFORE = date(2009, 8, 1)
ENDED = date(2019, 4, 15)


def price_with(load: Decimal | None, nav: Decimal, on: date) -> Decimal:
    """What a unit really cost. `load` is a percentage, and `on` is the day the unit is bought."""
    return nav * (1 + load / 100) if load and on < ENDED else nav
