"""Loans: who is owed, how much, and the EMI."""

from collections import defaultdict
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.errors import NotFound, about
from app.models import LoanBalances, Loans
from app.schemas.loans import LoanChange, LoanIn, LoanOut, OwedIn
from app.services import account_service
from app.services.kept_reads import kept_assets
from app.utils.dates import monthly_on, today

ZERO = Decimal(0)


@dataclass
class Loan:
    details: Loans
    balances: list[LoanBalances]  # oldest first

    def owed_on(self, day: date) -> Decimal:
        """Nothing before the first amount that was entered, as with accounts."""
        return next((item.owed for item in reversed(self.balances) if item.on_date <= day), ZERO)

    @property
    def owed(self) -> Decimal:
        return self.owed_on(today())

    @property
    def next_due(self) -> date | None:
        return monthly_on(self.details.emi_day, today()) if self.details.emi_day and self.owed else None


@kept_assets
def all_of(db: Session, user_id: int) -> list[Loan]:
    loans = db.scalars(select(Loans).where(Loans.user_id == user_id).order_by(Loans.id)).all()
    balances = defaultdict(list)
    for item in db.scalars(
        select(LoanBalances)
        .where(LoanBalances.loan_id.in_([loan.id for loan in loans]))
        .order_by(LoanBalances.on_date)
        .execution_options(populate_existing=True)
    ):
        balances[item.loan_id].append(item)
    return [Loan(loan, balances[loan.id]) for loan in loans]


def list_all(db: Session, user_id: int) -> list[LoanOut]:
    accounts = {item.id: item.name for item in account_service.all_of(db, user_id)}
    return [
        LoanOut(
            id=loan.details.id,
            name=loan.details.name,
            lender=loan.details.lender,
            emi=loan.details.emi,
            emi_day=loan.details.emi_day,
            account_id=loan.details.account_id,
            account_name=accounts.get(loan.details.account_id),
            owed=loan.owed,
            updated_on=loan.balances[-1].on_date,
            next_due=loan.next_due,
        )
        for loan in all_of(db, user_id)
    ]


def find(db: Session, user_id: int, loan_id: int) -> Loans:
    loan = db.get(Loans, loan_id)
    if loan is None or loan.user_id != user_id:
        raise NotFound("Loan not found")
    return loan


def _fill(db: Session, user_id: int, loan: Loans, details: LoanChange) -> None:
    account_service.check_link(db, user_id, details.account_id, loan.account_id)
    for name in LoanChange.model_fields:
        setattr(loan, name, getattr(details, name))


def _set_owed(db: Session, loan_id: int, details: OwedIn) -> None:
    db.execute(
        insert(LoanBalances)
        .values(loan_id=loan_id, on_date=details.on, owed=details.owed)
        .on_conflict_do_update(index_elements=["loan_id", "on_date"], set_={"owed": details.owed})
    )


def add(db: Session, user_id: int, details: LoanIn) -> None:
    loan = Loans(user_id=user_id)
    _fill(db, user_id, loan, details)
    db.add(loan)
    db.flush()
    _set_owed(db, loan.id, details)
    db.commit()


def change(db: Session, user_id: int, loan_id: int, details: LoanChange) -> None:
    _fill(db, user_id, find(db, user_id, loan_id), details)
    db.commit()


def change_emi(db: Session, user_id: int, loan_id: int, changed: dict) -> None:
    """A new EMI or account, and the rest as it was. The caller commits."""
    loan = find(db, user_id, loan_id)
    now = {name: getattr(loan, name) for name in LoanChange.model_fields}
    with about(loan.name):
        _fill(db, user_id, loan, LoanChange(**(now | changed)))


def set_owed(db: Session, user_id: int, loan_id: int, details: OwedIn) -> None:
    _set_owed(db, find(db, user_id, loan_id).id, details)
    db.commit()


def delete(db: Session, user_id: int, loan_id: int) -> None:
    db.delete(find(db, user_id, loan_id))
    db.commit()
