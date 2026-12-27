from decimal import Decimal

from sqlalchemy import Boolean, CheckConstraint, Column, Date, DateTime, ForeignKey, Index, Integer, String, func, text

from app.db.base import Base
from app.models.public_id import HasPublicId
from app.models.types import MONEY, PRICE, UNITS


class Transactions(HasPublicId, Base):
    """Every mutual fund buy and sell. This table is the source of truth for holdings."""

    __tablename__ = "transactions"
    __table_args__ = (
        CheckConstraint("txn_type IN ('BUY', 'SELL')", name="ck_transactions_type"),
        CheckConstraint("amount > 0 AND nav > 0 AND units > 0", name="ck_transactions_positive"),
        CheckConstraint("charges >= 0 AND charges < amount", name="ck_transactions_charges"),
        Index("ix_transactions_user_scheme_date", "user_id", "scheme_code", "txn_date"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    scheme_code = Column(Integer, ForeignKey("mutual_funds.scheme_code"), nullable=False)
    sip_id = Column(Integer, ForeignKey("sips.id"), index=True)  # empty = one-off transaction
    txn_type = Column(String, nullable=False)
    txn_date = Column(Date, nullable=False)  # the date the user chose
    nav_date = Column(Date)  # the date whose NAV applied (later than txn_date after a holiday)
    amount = Column(MONEY, nullable=False)  # paid, or received
    # Stamp duty, which is part of the amount but buys no units
    charges = Column(MONEY, nullable=False, server_default="0", default=0)
    nav = Column(PRICE, nullable=False)
    nav_is_custom = Column(Boolean, nullable=False, server_default=text("false"), default=False)  # typed by the user
    units = Column(UNITS, nullable=False)
    account_id = Column(Integer, ForeignKey("accounts.id"))  # paid from, or into for a sale
    created_at = Column(DateTime(timezone=True), server_default=func.now())

    @property
    def invested(self) -> Decimal:
        """The part of a purchase that bought units. All of it for a sale."""
        return self.amount - self.charges
