"""The shape every kind of investment reports in.

Each investment service turns its own tables into Positions. portfolio_service only knows
Positions, so a new kind of investment needs no change to the others.
"""

from collections.abc import Callable
from dataclasses import dataclass, field
from datetime import date, time
from decimal import Decimal
from enum import IntEnum

from app.calculations.price_series import PriceSeries


@dataclass(frozen=True)
class CashFlow:
    """Money moving into (positive) or out of (negative) an investment."""

    on: date
    amount: Decimal
    entry_id: int | None = None  # the entry that caused it, where there is one
    is_closing: bool = False


@dataclass(frozen=True)
class Snapshot:
    invested: Decimal
    value: Decimal


@dataclass(frozen=True)
class Traded:
    """All that was ever bought and sold of something, also what is no longer held."""

    units_bought: Decimal
    bought: Decimal  # what was paid for them
    units_sold: Decimal
    sold: Decimal  # what was received for them


class Visibility(IntEnum):
    """What the user's family sees of an investment or a transaction. The higher one wins where two meet."""

    SHOWN = 0
    HIDDEN = 1  # its amount counts, without saying what it is
    LEFT_OUT = 2  # as if it didn't exist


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
    price_before: tuple[date, Decimal] | None = None  # the one before the latest, only for funds
    income: Decimal = Decimal(0)  # interest or dividends already paid out
    traded: Traded | None = None  # only for funds
    groups: dict[str, str] = field(default_factory=dict)  # for the diversification split
    prices: PriceSeries | None = None  # only for SIPs, to compare with buying it all on day one
    # Divides it by how visible each of its transactions is, given by their ids. Empty when it has none of its own.
    parted: "Callable[[Callable[[int], Visibility]], dict[Visibility, Position]] | None" = None

    @property
    def gain(self) -> Decimal:
        return self.value - self.invested + self.realised + self.income

    @property
    def is_open(self) -> bool:
        return self.value > 0 or self.invested > 0


@dataclass(frozen=True)
class Chosen:
    """Which holdings to look at. Whatever is empty leaves nothing out."""

    kinds: tuple[str, ...] = ()  # keys of investment_types
    places: tuple[str, ...] = ()  # fund houses, banks and companies
    state: str | None = None  # "open" or "closed"

    def includes(self, item: Position) -> bool:
        return (
            (not self.kinds or item.groups.get("type") in self.kinds)
            and (not self.places or item.groups.get("issuer") in self.places)
            and (self.state is None or item.is_open == (self.state == "open"))
        )


@dataclass(frozen=True)
class AccountMovement:
    """Money into (positive) or out of (negative) one of the user's accounts, whatever caused it."""

    account_id: int
    on: date
    amount: Decimal
    label: str
    source: str  # ENTRY, or the kind of investment
    ref: str  # the public id of the entry or the investment, or the scheme code or symbol of what was bought
    order: int = 0  # keeps movements of one day in the order they were added
    entry_id: int | None = None  # only for an ENTRY
    at: time = time.min  # those without a time come first on their day
    is_recurring: bool = False  # made by a SIP, a recurring payment or a deposit that repeats
    # The purchase or sale it paid, as its table, its number and its tab on the transactions page
    trade: tuple[str, int, str] | None = None
    posted_on: date | None = None  # when the bank counted it, where a statement shows that this was later

    @property
    def day(self) -> date:
        """The day it changes the balance."""
        return self.posted_on or self.on


@dataclass(frozen=True)
class DuePayment:
    """A payment to an investment that is coming up."""

    ref: str
    name: str
    on: date
    amount: Decimal
    account_id: int | None
    is_estimate: bool = False  # the amount depends on a price that isn't known yet
    issuer: str | None = None  # whose logo it gets: the fund house, company or bank
    category_id: int | None = None
