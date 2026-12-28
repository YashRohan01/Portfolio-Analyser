"""Divides the trades of one holding into groups, so that each group is a holding of its own.

Every purchase and sale has a level. A unit that was bought in a purchase of one level and sold in a sale of another
goes to the higher of the two, together with its share of the money on both sides. So no group ever sells more than it
bought, units that are still held stay with their purchase, and the groups add up to the whole.
"""

from collections import defaultdict
from collections.abc import Callable, Sequence
from dataclasses import replace
from decimal import Decimal
from enum import IntEnum

from app.calculations.ledger import DUST, Trade, replay


def part[Level: IntEnum](trades: Sequence[Trade], level_of: Callable[[int], Level]) -> dict[Level, list[Trade]]:
    """The trades of each level. The ids have to differ from each other."""
    by_id = {trade.id: trade for trade in trades}
    ledger = replay(trades)
    units: dict[tuple[Level, int], Decimal] = defaultdict(Decimal)
    for lot in ledger.open_lots:
        units[level_of(lot.trade_id), lot.trade_id] += lot.units_left
    for sale in ledger.sales:
        for piece in sale.parts:
            level = max(level_of(piece.lot_id), level_of(sale.trade_id))
            units[level, piece.lot_id] += piece.units
            units[level, sale.trade_id] += piece.units
    groups = defaultdict(list)
    for (level, number), count in units.items():
        trade = by_id[number]
        if trade.units - count <= DUST:
            groups[level].append(trade)
        elif count > DUST:
            groups[level].append(replace(trade, units=count, amount=trade.amount * count / trade.units))
    return dict(groups)
