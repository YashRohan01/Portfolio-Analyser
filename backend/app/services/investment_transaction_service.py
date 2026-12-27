"""What went into deposits, metals and the other investments and came out of them, as one list of transactions.

Nothing is stored for this list. It is worked out from the investments and their entries, as their value is, so it
always agrees with the balances of the accounts.
"""

from collections.abc import Iterator
from decimal import Decimal

from sqlalchemy.orm import Session

from app.models import InvestmentEntries, Investments
from app.schemas.investments import InvestmentTransactionOut, InvestmentTransactionPage
from app.schemas.narrowing import Narrowing
from app.schemas.pages import PageRequest, cut
from app.services import account_service, investment_service, narrowing_service
from app.services.contracts import CashFlow
from app.services.investment_types import RECURRING, TYPES

CENT = Decimal("0.01")
FIXED_DEPOSITS = {"BANK_FD", "TAX_SAVER_FD", "CORPORATE_FD", "PO_TD"}
# What is typed in the search can also be one of these
WORDS = {
    "OPENING": "Deposited",
    "INSTALMENT": "Instalment",
    "INTEREST": "Interest",
    "CLOSING": "Closed",
    "DEPOSIT": "Deposited",
    "WITHDRAW": "Withdrawn",
    "BUY": "Bought",
    "SELL": "Sold",
    "INCOME": "Income",
}


def _what(flow: CashFlow, entry: InvestmentEntries | None, investment: Investments) -> str:
    if flow.is_closing:
        return "CLOSING"
    if entry is not None:
        return entry.kind
    if flow.amount < 0:
        return "INTEREST"
    return "INSTALMENT" if TYPES[investment.type].method == RECURRING else "OPENING"


def _removes(what: str, entry: InvestmentEntries | None, investment: Investments) -> str | None:
    if what == "CLOSING":
        return None if investment.moved_to_id else "CLOSING"
    if entry is not None:
        return None if investment.closed_on else "ENTRY"  # it has to be opened again first
    return None if what == "INTEREST" else "INVESTMENT"


def _found(db: Session, user_id: int, asked: Narrowing) -> Iterator[tuple[Investments, InvestmentTransactionOut]]:
    accounts = {account.id: account.name for account in account_service.all_of(db, user_id)}
    for investment, valued, known in investment_service.all_of(db, user_id):
        kind, entries = TYPES[investment.type], {item.id: item for item in known}
        for flow in valued.flows:
            entry = entries.get(flow.entry_id)
            what = _what(flow, entry, investment)
            account_id = investment_service.account_of(flow, entry, investment)
            amount = abs(flow.amount).quantize(CENT)
            row = InvestmentTransactionOut(
                investment_id=investment.id,
                name=investment.name,
                type_name=kind.name,
                what=what,
                label=entry and entry.label,
                on=flow.on,
                amount=amount,
                direction="IN" if flow.amount > 0 else "OUT",
                account_id=account_id,
                account_name=accounts.get(account_id),
                entry_id=entry and entry.id,
                monthly=bool(entry and entry.monthly),
                removes=_removes(what, entry, investment),
            )
            texts = [row.name, investment.institution, kind.name, kind.group, row.label, row.account_name, WORDS[what]]
            if narrowing_service.fits(asked, texts=texts, amount=amount, on=flow.on, account_id=account_id):
                yield investment, row


def counts(db: Session, user_id: int, asked: Narrowing) -> tuple[int, int]:
    """Of fixed deposits, and of everything else."""
    are_fixed = [investment.type in FIXED_DEPOSITS for investment, _ in _found(db, user_id, asked)]
    return sum(are_fixed), len(are_fixed) - sum(are_fixed)


def list_page(
    db: Session,
    user_id: int,
    paging: PageRequest,
    asked: Narrowing,
    fixed_deposits: bool | None = None,
    direction: str | None = None,
) -> InvestmentTransactionPage:
    rows = [
        row
        for investment, row in _found(db, user_id, asked)
        if (fixed_deposits is None or fixed_deposits == (investment.type in FIXED_DEPOSITS))
        and direction in (None, row.direction)
    ]
    rows.sort(key=lambda row: row.on, reverse=True)
    page = cut(rows, paging)
    return InvestmentTransactionPage(total=page.total, items=page.items)
