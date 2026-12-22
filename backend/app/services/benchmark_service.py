"""Index comparisons: the same money, on the same dates, in a fund that tracks an index.

Index fund NAVs include dividends, less a small fund cost, so they are a fair yardstick.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.calculations.price_series import PriceSeries
from app.services import nav_service
from app.services.contracts import CashFlow


@dataclass(frozen=True)
class Benchmark:
    key: str
    name: str
    # Index funds in order of preference. Later ones have a longer history.
    scheme_codes: tuple[int, ...]


BENCHMARKS = {
    benchmark.key: benchmark
    for benchmark in (
        Benchmark("NIFTY50", "Nifty 50", (120716, 100822)),  # UTI Nifty 50: Direct, Regular
        Benchmark("NIFTY500", "Nifty 500", (147625, 147626)),  # Motilal Oswal Nifty 500: Direct, Regular
        Benchmark("MIDCAP150", "Nifty Midcap 150", (147622, 148726)),  # Motilal Oswal, Nippon
        Benchmark("SMALLCAP250", "Nifty Smallcap 250", (147623, 148519)),  # Motilal Oswal, Nippon
        Benchmark("SENSEX", "BSE Sensex", (119065, 101281)),  # HDFC Sensex: Direct, Regular
    )
}

# The index a fund is measured against, by words in its category. Later ones are the fallback.
INDEX_FOR = (("large & mid", "NIFTY500"), ("small", "SMALLCAP250"), ("mid cap", "MIDCAP150"), ("large cap", "NIFTY50"))


def index_for(category: str) -> str | None:
    """Actively run equity funds only. An index fund follows its index, so being a little behind says nothing."""
    text = category.lower()
    if "equity" not in text and "elss" not in text:
        return None
    return next((key for words, key in INDEX_FOR if words in text), "NIFTY500")


class IndexCopy:
    """What the cash flows would have become in the index."""

    def __init__(self, flows: list[CashFlow], prices: PriceSeries):
        self._prices = prices
        self._steps: list[tuple[date, Decimal]] = []
        units = Decimal(0)
        for flow in sorted(flows, key=lambda f: (f.on, f.amount < 0)):
            day, price = prices.on_or_after(flow.on) or prices.on_or_before(flow.on)
            # Never below zero: if the index did worse, it runs out of money before you do.
            units = max(Decimal(0), units + flow.amount / price)
            self._steps.append((flow.on, units))

    def value_on(self, day: date) -> Decimal:
        units = Decimal(0)
        for on, held in self._steps:
            if on > day:
                break
            units = held
        found = self._prices.on_or_before(day)
        return units * found[1] if found else Decimal(0)


def copy_into_index(benchmark: Benchmark, flows: list[CashFlow]) -> IndexCopy | None:
    """None if no fund tracking this index existed when the first money went in."""
    first = min(flow.on for flow in flows)
    for scheme_code in benchmark.scheme_codes:
        prices = nav_service.history_or_empty(scheme_code)
        if prices and prices.first_date <= first:
            return IndexCopy(flows, prices)
    return None
