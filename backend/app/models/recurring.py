from sqlalchemy import Boolean, CheckConstraint, Column, Date, DateTime, ForeignKey, Index, Integer, String, func

from app.db.base import Base
from app.models.public_id import HasPublicId
from app.models.types import MONEY


class RecurringPayments(HasPublicId, Base):
    """Money that leaves an account again and again: rent, a subscription, an EMI or a deposit into an investment.

    SIPs and recurring deposits are not here. They have their own dates and take the money themselves."""

    __tablename__ = "recurring_payments"
    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_recurring_payments_amount"),
        CheckConstraint(
            "repeat_on IN ('SAME_DAY', 'SAME_WEEKDAY', 'LAST_WEEKDAY')", name="ck_recurring_payments_repeat_on"
        ),
        CheckConstraint("num_nonnulls(investment_id, loan_id) <= 1", name="ck_recurring_payments_one_link"),
        Index("ix_recurring_payments_user_id", "user_id"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    account_id = Column(Integer, ForeignKey("accounts.id"), nullable=False)
    name = Column(String, nullable=False)  # who or what it is paid to
    amount = Column(MONEY, nullable=False)
    category_id = Column(Integer, ForeignKey("categories.id"))
    note = Column(String)
    # What the money goes into. With neither it is only an expense.
    investment_id = Column(Integer, ForeignKey("investments.id", ondelete="CASCADE"))
    loan_id = Column(Integer, ForeignKey("loans.id", ondelete="SET NULL"))
    interval_count = Column(Integer, nullable=False)
    interval_unit = Column(String, nullable=False)  # DAY, WEEK, MONTH or YEAR
    repeat_on = Column(String, nullable=False)  # for months: a date or a weekday
    start_date = Column(Date, nullable=False)  # the dates are counted from here
    end_date = Column(Date)  # empty = goes on until it is paused or deleted
    # The place in the schedule of the payment that is due next. Everything before it was paid or skipped, so a
    # payment that the user deletes isn't made again.
    next_index = Column(Integer, nullable=False, server_default="0", default=0)
    is_paused = Column(Boolean, nullable=False, server_default="false", default=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
