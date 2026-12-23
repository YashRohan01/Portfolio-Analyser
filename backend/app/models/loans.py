from sqlalchemy import CheckConstraint, Column, Date, DateTime, ForeignKey, Index, Integer, String, func

from app.db.base import Base
from app.models.public_id import HasPublicId
from app.models.types import MONEY


class Loans(HasPublicId, Base):
    """Money the user owes. Its EMIs are ordinary expenses; the amount owed is what the lender says."""

    __tablename__ = "loans"
    __table_args__ = (
        CheckConstraint("emi > 0 AND emi_day BETWEEN 1 AND 31", name="ck_loans_emi"),
        Index("ix_loans_user_id", "user_id"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    name = Column(String, nullable=False)
    lender = Column(String)
    emi = Column(MONEY)
    emi_day = Column(Integer)
    account_id = Column(Integer, ForeignKey("accounts.id"))  # the EMI is paid from here
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class LoanBalances(Base):
    """What was owed from a day on, until the next one."""

    __tablename__ = "loan_balances"
    __table_args__ = (CheckConstraint("owed >= 0", name="ck_loan_balances_owed"),)

    loan_id = Column(Integer, ForeignKey("loans.id", ondelete="CASCADE"), primary_key=True)
    on_date = Column(Date, primary_key=True)
    owed = Column(MONEY, nullable=False)
