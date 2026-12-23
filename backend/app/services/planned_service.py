"""Payments that are already decided: SIPs, recurring payments, instalments, loan EMIs and card bills.

Nothing here is saved."""

from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy.orm import Session

from app.schemas.accounts import PlannedOut, PlannedPage
from app.schemas.pages import PageRequest, cut
from app.services import (
    balance_service,
    fund_portfolio_service,
    investment_service,
    loan_service,
    recurring_service,
    sip_service,
)
from app.services.balance_service import Book
from app.services.loan_service import Loan
from app.utils.dates import today

AHEAD = timedelta(days=366)
MONTH = timedelta(days=30)


@dataclass(frozen=True)
class Payment:
    kind: str
    name: str
    on: date
    amount: Decimal
    account_id: int | None
    ref: str
    is_estimate: bool = False
    issuer: str | None = None
    category_id: int | None = None


def payments(db: Session, user_id: int, loans: list[Loan], until: date) -> list[Payment]:
    """Every recurring payment, SIP purchase, instalment and EMI from today on, the soonest first."""
    found = [
        Payment(
            kind,
            item.name,
            item.on,
            item.amount,
            item.account_id,
            item.ref,
            item.is_estimate,
            item.issuer,
            item.category_id,
        )
        for kind, items in (
            ("PAYMENT", recurring_service.due_until(db, user_id, until)),
            ("SIP", sip_service.due_until(db, user_id, until)),
            ("INSTALMENT", investment_service.instalments_until(db, user_id, until)),
        )
        for item in items
    ]
    paid = recurring_service.paid_loans(db, user_id)
    found += [
        Payment(
            "EMI",
            loan.details.name,
            loan.next_due,
            loan.details.emi,
            loan.details.account_id,
            loan.details.public_id,
            issuer=loan.details.lender,
        )
        for loan in loans
        if loan.next_due and loan.next_due <= until and loan.details.id not in paid
    ]
    return sorted(found, key=lambda item: item.on)


def card_bills(book: Book) -> list[Payment]:
    """The next bill of every card that something is owed on."""
    result = []
    for account in book.accounts.values():
        owed, due = -book.balance(account.id), balance_service.next_due(account, today())
        if account.closed_on is None and owed > 0 and due:
            result.append(
                Payment("CARD_BILL", account.name, due, owed, account.id, account.public_id, issuer=account.bank)
            )
    return result


def list_page(db: Session, user_id: int, account_ids: list[int] | None, paging: PageRequest) -> PlannedPage:
    """The next payment of each plan, so a daily SIP doesn't hide everything else."""
    book = balance_service.book(db, user_id)
    coming = payments(db, user_id, loan_service.all_of(db, user_id), today() + AHEAD) + card_bills(book)
    if account_ids:
        coming = [item for item in coming if item.account_id in account_ids]
    first: dict[tuple[str, str], Payment] = {}
    for item in sorted(coming, key=lambda item: item.on):
        first.setdefault((item.kind, item.ref), item)
    page = cut(list(first.values()), paging)
    # A SIP in a share is named after its company
    companies = [item.name for item in page.items if item.kind == "SIP" and item.issuer == item.name]
    isins = fund_portfolio_service.isins_of(db, companies)
    return PlannedPage(
        total=page.total,
        month=sum((item.amount for item in coming if item.on <= today() + MONTH), Decimal(0)),
        items=[
            PlannedOut(
                kind=item.kind,
                name=item.name,
                on=item.on,
                amount=item.amount,
                is_estimate=item.is_estimate,
                ref=item.ref,
                account_id=item.account_id,
                account_name=book.accounts[item.account_id].name if item.account_id else None,
                issuer=item.issuer,
                isin=isins.get(item.name),
                category_id=item.category_id,
            )
            for item in page.items
        ],
    )
