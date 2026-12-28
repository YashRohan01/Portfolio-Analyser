"""Replays buys and sells into what is held, what it cost and what each sale earned.

The oldest units are sold first, as fund houses and brokers count them. So the cost of what is held is what was paid for
the units that are left, and lots show which purchase each sold unit came from and how long it was held.
"""

from bisect import bisect_right
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

ZERO = Decimal(0)
DUST = Decimal("0.0000001")  # what rounding can leave behind, for example after a 3:1 merger of shares


@dataclass(frozen=True)
class Trade:
    id: int
    kind: str  # BUY or SELL
    on: date
    units: Decimal
    amount: Decimal  # money paid, or money received


@dataclass
class Lot:
    """One purchase and how much of it is left."""

    trade_id: int
    bought_on: date
    units_bought: Decimal
    units_left: Decimal
    price: Decimal  # money paid per unit


@dataclass(frozen=True)
class LotSale:
    """The part of a sale that came from one purchase."""

    lot_id: int
    bought_on: date
    held_days: int
    units: Decimal
    buy_price: Decimal
    sell_price: Decimal

    @property
    def gain_per_unit(self) -> Decimal:
        return self.sell_price - self.buy_price

    @property
    def gain(self) -> Decimal:
        return self.gain_per_unit * self.units


@dataclass(frozen=True)
class Sale:
    trade_id: int
    sold_on: date
    units: Decimal
    amount: Decimal
    gain: Decimal
    parts: list[LotSale]


@dataclass(frozen=True)
class Step:
    """What was held from this date on."""

    on: date
    units: Decimal
    cost: Decimal


@dataclass
class Ledger:
    units: Decimal = ZERO
    cost: Decimal = ZERO
    realised: Decimal = ZERO
    lots: list[Lot] = field(default_factory=list)
    sales: list[Sale] = field(default_factory=list)
    steps: list[Step] = field(default_factory=list)

    @property
    def average_cost(self) -> Decimal:
        """Paid for each unit that is still held."""
        return self.cost / self.units if self.units else ZERO

    def held_on(self, day: date) -> tuple[Decimal, Decimal]:
        """The units at the end of a day, and what they cost."""
        index = bisect_right(self.steps, day, key=lambda step: step.on) - 1
        return (self.steps[index].units, self.steps[index].cost) if index >= 0 else (ZERO, ZERO)

    def units_on(self, day: date) -> Decimal:
        """What was held at the end of a day."""
        return self.held_on(day)[0]

    @property
    def open_lots(self) -> list[Lot]:
        return [lot for lot in self.lots if lot.units_left > 0]


class NotEnoughUnits(Exception):
    def __init__(self, on: date, held: Decimal, wanted: Decimal, trade_id: int = 0):
        super().__init__(f"{wanted} units sold on {on} but only {held} held")
        self.on, self.held, self.wanted, self.trade_id = on, held, wanted, trade_id


def replay(trades: Iterable[Trade]) -> Ledger:
    """Apply trades in date order. On the same day, buys count before sells."""
    ledger = Ledger()
    for trade in sorted(trades, key=lambda t: (t.on, t.kind != "BUY", t.id)):
        if trade.kind == "BUY":
            _buy(ledger, trade)
        else:
            _sell(ledger, trade)
        ledger.steps.append(Step(trade.on, ledger.units, ledger.cost))
    return ledger


def _buy(ledger: Ledger, trade: Trade) -> None:
    ledger.units += trade.units
    ledger.cost += trade.amount
    ledger.lots.append(Lot(trade.id, trade.on, trade.units, trade.units, trade.amount / trade.units))


def _sell(ledger: Ledger, trade: Trade) -> None:
    if trade.units - ledger.units > DUST:
        raise NotEnoughUnits(trade.on, ledger.units, trade.units, trade.id)
    sells_all = abs(trade.units - ledger.units) <= DUST
    price = trade.amount / trade.units
    parts, wanted = [], trade.units
    for lot in ledger.open_lots:
        taken = min(lot.units_left, wanted)
        lot.units_left -= taken
        wanted -= taken
        parts.append(LotSale(lot.trade_id, lot.bought_on, (trade.on - lot.bought_on).days, taken, lot.price, price))
        if lot.units_left <= DUST:
            lot.units_left = ZERO
        if wanted <= DUST:
            break
    cost = ledger.cost if sells_all else sum((part.units * part.buy_price for part in parts), ZERO)
    ledger.units = ZERO if sells_all else ledger.units - trade.units
    ledger.cost -= cost
    ledger.realised += trade.amount - cost
    ledger.sales.append(Sale(trade.id, trade.on, trade.units, trade.amount, trade.amount - cost, parts))
