"""A purchase or sale that the app can lead to, such as the one that stops a change."""

from datetime import date
from typing import Literal

from pydantic import BaseModel

from app.schemas.ids import Ref


class InTheWay(BaseModel):
    id: Ref
    # The tab of the transactions page that lists it
    kind: Literal["funds", "stocks", "etfs", "other_assets"]
    on: date
