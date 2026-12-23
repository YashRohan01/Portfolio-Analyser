from datetime import date
from typing import Literal

from pydantic import BaseModel

from app.schemas.ids import Ref
from app.schemas.numbers import Rupees


class WealthPart(BaseModel):
    """One line of what the wealth is made of. What is owed is less than zero."""

    group: Literal["ACCOUNTS", "INVESTMENTS", "CARDS", "LOANS"]
    kind: str  # the type of account, the asset type, or LOAN
    ref: Ref
    name: str
    value: Rupees


class MonthOut(BaseModel):
    """This month so far."""

    since: date
    income: Rupees
    spent: Rupees
    invested: Rupees  # paid into investments from the user's accounts, less what came back
    left: Rupees


class AttentionOut(BaseModel):
    """Something to do or to know soon, in words."""

    kind: Literal[
        "CATEGORY", "PAYMENT", "SIP", "INSTALMENT", "EMI", "CARD_BILL", "LOW_BALANCE", "NO_ACCOUNT", "SAVINGS"
    ]
    text: str
    is_urgent: bool
    ref: Ref | None = None


class WealthOut(BaseModel):
    total: Rupees
    accounts: Rupees
    investments: Rupees
    cards: Rupees  # owed on cards and overdrawn accounts
    loans: Rupees
    change: Rupees  # this month, without what was only added to the app
    newly_added: Rupees  # accounts and loans that were added to the app this month
    month: MonthOut
    parts: list[WealthPart]
    attention: list[AttentionOut]


class WealthPoint(BaseModel):
    date: date
    accounts: float
    investments: float
    owed: float
    total: float
