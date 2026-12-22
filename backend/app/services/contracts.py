"""The shape every kind of investment reports in.

Each investment service turns its own tables into Positions. portfolio_service only knows
Positions, so a new kind of investment needs no change to the others.
"""

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal


@dataclass(frozen=True)
class CashFlow:
    """Money moving into (positive) or out of (negative) an investment."""

    on: date
    amount: Decimal


@dataclass(frozen=True)
class Snapshot:
    invested: Decimal
    value: Decimal


@dataclass
class Position:
    asset_type: str
    ref: str  # unique within the asset type
    name: str
    invested: Decimal
    value: Decimal
    realised: Decimal
    flows: list[CashFlow]
    snapshot_on: Callable[[date], Snapshot]  # what it cost and was worth on any past day
    units: Decimal | None = None
    price: Decimal | None = None
    price_date: date | None = None
    income: Decimal = Decimal(0)  # interest or dividends already paid out
    groups: dict[str, str] = field(default_factory=dict)  # for the diversification split

    @property
    def gain(self) -> Decimal:
        return self.value - self.invested + self.realised + self.income

    @property
    def is_open(self) -> bool:
        return self.value > 0 or self.invested > 0
