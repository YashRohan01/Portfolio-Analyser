from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Time,
    UniqueConstraint,
    func,
)

from app.db.base import Base
from app.models.public_id import HasPublicId
from app.models.types import MONEY, PRICE, RATE, UNITS


class SIPS(HasPublicId, Base):
    """A plan to invest the same amount, or buy the same quantity, again and again."""

    __tablename__ = "sips"
    __table_args__ = (
        CheckConstraint("repeat_on IN ('SAME_DAY', 'SAME_WEEKDAY', 'LAST_WEEKDAY')", name="ck_sips_repeat_on"),
        CheckConstraint("num_nonnulls(scheme_code, stock_id) = 1", name="ck_sips_one_asset"),
        CheckConstraint("quantity > 0", name="ck_sips_quantity"),
        CheckConstraint("entry_load > 0 AND entry_load < 10", name="ck_sips_entry_load"),
        CheckConstraint("price_at IN ('OPEN', 'CLOSE', 'CUSTOM')", name="ck_sips_price_at"),
        CheckConstraint("(price_at = 'CUSTOM') = (price_time IS NOT NULL)", name="ck_sips_price_time"),
        Index("ix_sips_user_id", "user_id"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    # What it buys: a fund, or a stock or ETF
    scheme_code = Column(Integer, ForeignKey("mutual_funds.scheme_code"))
    stock_id = Column(Integer, ForeignKey("stocks.id"))
    # What it buys each time: one of these
    amount = Column(MONEY)
    quantity = Column(UNITS)
    # In percent, for a fund bought by a SIP that began before August 2009. Such purchases cost more than the NAV.
    entry_load = Column(RATE)
    # Which price of the day a stock or ETF is bought at. A fund has only its NAV.
    price_at = Column(String, nullable=False, server_default="CLOSE", default="CLOSE")  # OPEN, CLOSE or CUSTOM
    price_time = Column(Time)  # for CUSTOM, in India
    frequency = Column(String)  # in words, such as "Every 2 weeks"
    interval_count = Column(Integer, nullable=False, server_default="1")
    interval_unit = Column(String, nullable=False, server_default="MONTH")  # DAY, WEEK, MONTH or YEAR
    repeat_on = Column(String, nullable=False, server_default="SAME_DAY")  # for months: a date or a weekday
    sip_day = Column(Integer)
    start_date = Column(Date)  # the schedule counts from here, which moves when the schedule is changed
    end_date = Column(Date)  # empty = runs until stopped
    status = Column(String)  # ACTIVE, PAUSED or STOPPED
    paused_on = Column(Date)  # purchases up to this day still count
    account_id = Column(Integer, ForeignKey("accounts.id"))  # it is paid from here
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class SipInstallments(HasPublicId, Base):
    """One purchase date of a SIP. It turns into a transaction once its NAV or closing price is out."""

    __tablename__ = "sip_installments"
    __table_args__ = (
        UniqueConstraint("sip_id", "purchase_date", name="uq_sip_installments_date"),
        CheckConstraint("status IN ('SCHEDULED', 'POSTED', 'SKIPPED')", name="ck_sip_installments_status"),
        CheckConstraint("amount > 0", name="ck_sip_installments_amount"),
        CheckConstraint("custom_nav > 0 AND custom_units > 0", name="ck_sip_installments_custom"),
        CheckConstraint("custom_invested > 0", name="ck_sip_installments_invested"),
        Index("ix_sip_installments_due", "status", "purchase_date"),
    )

    id = Column(Integer, primary_key=True)
    sip_id = Column(Integer, ForeignKey("sips.id", ondelete="CASCADE"), nullable=False)
    sequence = Column(Integer, nullable=False)  # its place in the schedule, below zero if it isn't part of it
    purchase_date = Column(Date, nullable=False)
    amount = Column(MONEY)  # only when it differs from the SIP's amount
    custom_invested = Column(MONEY)  # typed by the user: what is left of the amount after stamp duty
    custom_nav = Column(PRICE)  # a price typed by the user, used instead of the published NAV
    custom_units = Column(UNITS)  # units typed by the user, to match a statement
    status = Column(String, nullable=False)
    # Skipped because the bank didn't pay it
    is_failed = Column(Boolean, nullable=False, server_default="false", default=False)
    transaction_id = Column(Integer, ForeignKey("transactions.id", ondelete="SET NULL"), unique=True)
    stock_transaction_id = Column(Integer, ForeignKey("stock_transactions.id", ondelete="SET NULL"), unique=True)

    @property
    def bought_id(self) -> int | None:
        """The transaction it became, in the table of what the SIP buys."""
        return self.stock_transaction_id if self.transaction_id is None else self.transaction_id
