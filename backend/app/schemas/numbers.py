"""How exact decimals are written in API answers: rounded, and as text so nothing is lost."""

from decimal import ROUND_HALF_UP, Decimal
from typing import Annotated

from pydantic import PlainSerializer


def _rounded(places: int):
    step = Decimal(1).scaleb(-places)
    return PlainSerializer(lambda value: format(value.quantize(step, ROUND_HALF_UP), "f"), return_type=str)


Rupees = Annotated[Decimal, _rounded(2)]
Price = Annotated[Decimal, _rounded(6)]  # NAVs and prices per unit
Units = Annotated[Decimal, _rounded(6)]
Ratio = Annotated[Decimal, _rounded(6)]  # 0.12 means 12%
