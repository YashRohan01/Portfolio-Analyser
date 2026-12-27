"""The transaction that stops a change, so the app can lead to it."""

from datetime import date
from typing import Literal

from pydantic import BaseModel

from app.schemas.ids import Ref


class InTheWay(BaseModel):
    id: Ref
    # The tab of the transactions page that lists it
    kind: Literal["funds", "stocks", "etfs", "other_assets"]
    on: date
