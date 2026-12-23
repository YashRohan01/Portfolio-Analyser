from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    func,
)

from app.db.base import Base
from app.models.public_id import HasPublicId
from app.models.types import MONEY, PRICE, RATE, UNITS


class Investments(HasPublicId, Base):
    """A deposit, account, bond, metal or anything else in app/services/investment_types.py."""

    __tablename__ = "investments"
    __table_args__ = (
        CheckConstraint("(closed_on IS NULL) = (closed_amount IS NULL)", name="ck_investments_closing"),
        Index("ix_investments_user", "user_id"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    type = Column(String, nullable=False)  # a key of TYPES, such as BANK_FD
    name = Column(String, nullable=False)
    institution = Column(String)  # bank, issuer, employer, shop
    start_date = Column(Date)
    maturity_date = Column(Date)
    amount = Column(MONEY)  # the deposit, or one monthly instalment
    rate = Column(RATE)  # percent a year
    compounding = Column(Integer)  # times a year, 0 for simple interest
    payout = Column(Integer)  # interest payments a year, 0 for all of it at maturity
    face_value = Column(PRICE)  # what a bond pays back per unit
    details = Column(JSON, nullable=False, server_default="{}")  # facts that change no calculation
    closed_on = Column(Date)
    closed_amount = Column(MONEY)
    account_id = Column(Integer, ForeignKey("accounts.id"))  # paid from, and where its interest goes
    closed_account_id = Column(Integer, ForeignKey("accounts.id"))  # where the money went if not the same account
    moved_to_id = Column(Integer, ForeignKey("accounts.id"))  # a savings account that became one of the accounts
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class InvestmentEntries(HasPublicId, Base):
    """Everything that happens after opening: money in and out, buys and sales, prices, new rates, income."""

    __tablename__ = "investment_entries"
    __table_args__ = (
        CheckConstraint(
            "kind IN ('DEPOSIT', 'WITHDRAW', 'BUY', 'SELL', 'VALUE', 'RATE', 'INCOME')",
            name="ck_investment_entries_kind",
        ),
        CheckConstraint(
            "kind NOT IN ('BUY', 'SELL') OR (quantity > 0 AND price > 0)", name="ck_investment_entries_trade"
        ),
        CheckConstraint("amount >= 0 AND charges >= 0", name="ck_investment_entries_positive"),
        Index("ix_investment_entries_investment", "investment_id", "entry_date"),
        Index("ix_investment_entries_recurring_id", "recurring_id"),
    )

    id = Column(Integer, primary_key=True)
    investment_id = Column(Integer, ForeignKey("investments.id", ondelete="CASCADE"), nullable=False)
    kind = Column(String, nullable=False)
    entry_date = Column(Date, nullable=False)
    amount = Column(MONEY)  # rupees in, out, earned, or the total value
    quantity = Column(UNITS)
    price = Column(PRICE)  # per unit
    charges = Column(MONEY, nullable=False, server_default="0")  # making charges, GST, brokerage
    rate = Column(RATE)
    label = Column(String)  # such as "Employer's share"
    monthly = Column(Boolean, nullable=False, server_default="false")  # repeats on the same day every month
    until = Column(Date)  # last day of a monthly entry, empty while it goes on
    account_id = Column(Integer, ForeignKey("accounts.id"))  # when it differs from the investment's
    recurring_id = Column(Integer, ForeignKey("recurring_payments.id", ondelete="SET NULL"))  # what made it


class WorldPrices(Base):
    """Daily world prices in US dollars, and the dollar in rupees. Used to estimate metals and crypto."""

    __tablename__ = "world_prices"

    symbol = Column(String, primary_key=True)
    price_date = Column(Date, primary_key=True)
    close = Column(Numeric(20, 6), nullable=False)
