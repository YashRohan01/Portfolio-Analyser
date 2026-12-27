"""The filters that every list of transactions understands."""

from datetime import date
from decimal import Decimal
from typing import Annotated

from fastapi import Depends, Query
from pydantic import BaseModel

from app.schemas.ids import AccountId


class Narrowing(BaseModel):
    """With nothing filled in, it leaves nothing out."""

    q: str | None = None
    account_ids: list[AccountId] | None = None
    since: date | None = None
    until: date | None = None
    lowest: Decimal | None = None
    highest: Decimal | None = None


Amount = Annotated[Decimal | None, Query(ge=0, max_digits=15, decimal_places=2)]


def _narrowing(
    q: Annotated[str | None, Query(max_length=100, description="Words, or an amount such as 450 or 1,500.50")] = None,
    account_id: Annotated[list[AccountId] | None, Query(max_length=100)] = None,
    since: date | None = None,
    until: date | None = None,
    lowest: Amount = None,
    highest: Amount = None,
) -> Narrowing:
    return Narrowing(q=q, account_ids=account_id, since=since, until=until, lowest=lowest, highest=highest)


Narrowed = Annotated[Narrowing, Depends(_narrowing)]
