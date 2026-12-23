from datetime import date

from pydantic import BaseModel

from app.schemas.ids import AccountId
from app.schemas.numbers import Rupees


class WidgetPart(BaseModel):
    name: str
    amount: Rupees
    share: float  # of the day's spending


class WidgetExpense(BaseModel):
    name: str  # who was paid, or what for
    amount: Rupees
    on: date


class WidgetPayment(BaseModel):
    name: str
    amount: Rupees
    on: date
    is_estimate: bool


class WidgetAccount(BaseModel):
    id: AccountId
    name: str
    balance: Rupees  # less than zero when it is owed


class WidgetsOut(BaseModel):
    """Everything the phone's home screen can show. The phone keeps the last answer for when it is offline."""

    day: date  # the day that `today` is about
    today: Rupees
    daily_average: Rupees | None  # of the 30 days before; without any spending in them there is none
    month: Rupees
    by_category: list[WidgetPart]  # today's
    last_expenses: list[WidgetExpense]
    two_weeks: list[float]  # spending of each day, today last
    accounts: list[WidgetAccount]
    wealth: Rupees
    portfolio: Rupees
    portfolio_gain: Rupees
    next_payment: WidgetPayment | None  # an instalment, EMI or card bill
    next_sip: WidgetPayment | None
