"""One small answer for the widgets on the phone's home screen, so they wake the server only once."""

from datetime import timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.schemas.narrowing import Narrowing
from app.schemas.widgets import WidgetAccount, WidgetExpense, WidgetPart, WidgetPayment, WidgetsOut
from app.services import (
    balance_service,
    entry_service,
    loan_service,
    planned_service,
    portfolio_service,
    spending_service,
    wealth_service,
)
from app.services.planned_service import Payment
from app.utils.dates import today

AVERAGE_DAYS = 30
GRAPH_DAYS = 14
LAST_EXPENSES = 3


def summary(db: Session, user_id: int) -> WidgetsOut:
    now = today()
    recent = spending_service.report(db, user_id, now - timedelta(days=AVERAGE_DAYS), now)
    amounts = [point.amount for point in recent.points]  # one for each day
    spent_today = spending_service.report(db, user_id, now, now)
    book = balance_service.book(db, user_id)
    coming = planned_service.payments(db, user_id, loan_service.all_of(db, user_id), now + planned_service.AHEAD)
    portfolio = portfolio_service.summary(db, user_id).total
    return WidgetsOut(
        day=now,
        today=spent_today.total,
        daily_average=_average(amounts[:-1]),
        month=spending_service.total(db, user_id, "EXPENSE", now.replace(day=1), now),
        by_category=[
            WidgetPart(name=part.name, amount=part.amount, share=part.share)
            for part in spent_today.by_category
            if part.amount
        ],
        last_expenses=[
            WidgetExpense(
                name=entry.payee or entry.subcategory_name or entry.category_name or "Expense",
                amount=entry.amount,
                on=entry.entry_date,
            )
            for entry in entry_service.list_page(db, user_id, Narrowing(), kind="EXPENSE", limit=LAST_EXPENSES).items
        ],
        two_weeks=amounts[-GRAPH_DAYS:],
        accounts=[
            WidgetAccount(id=account.id, name=account.name, balance=book.balance(account.id))
            for account in book.accounts.values()
            if account.closed_on is None
        ],
        wealth=wealth_service.total(db, user_id),
        portfolio=portfolio.value,
        portfolio_gain=portfolio.total_gain,
        next_payment=_first([*(item for item in coming if item.kind != "SIP"), *planned_service.card_bills(book)]),
        next_sip=_first([item for item in coming if item.kind == "SIP"]),
    )


def _average(amounts: list[float]) -> Decimal | None:
    """Per day, counted from the first day with spending: somebody new isn't compared with days before Kosh."""
    while amounts and not amounts[0]:
        amounts = amounts[1:]
    return Decimal(str(sum(amounts))) / len(amounts) if amounts else None


def _first(payments: list[Payment]) -> WidgetPayment | None:
    if not payments:
        return None
    item = min(payments, key=lambda payment: payment.on)
    return WidgetPayment(name=item.name, amount=item.amount, on=item.on, is_estimate=item.is_estimate)
