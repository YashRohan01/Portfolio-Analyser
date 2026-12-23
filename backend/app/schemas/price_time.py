"""When on a trading day a stock or ETF is bought, which decides its price."""

from dataclasses import dataclass
from datetime import time as clock
from typing import Annotated, Literal

from pydantic import AfterValidator

PriceAt = Literal["OPEN", "CLOSE", "CUSTOM"]

MARKET_OPENS, MARKET_CLOSES = clock(9, 15), clock(15, 30)


def _while_open(value: clock) -> clock:
    if not MARKET_OPENS <= value <= MARKET_CLOSES:
        raise ValueError("NSE and BSE trade from 09:15 to 15:30. Pick a time in between.")
    return value


TradingTime = Annotated[clock, AfterValidator(_while_open)]


@dataclass(frozen=True)
class PriceTime:
    at: PriceAt = "CLOSE"
    time: clock | None = None  # only for CUSTOM


AT_CLOSE = PriceTime()
