from sqlalchemy import CheckConstraint, Column, Date, DateTime, ForeignKey, Index, Integer, String, func

from app.db.base import Base
from app.models.types import MONEY, PRICE, UNITS


class Transactions(Base):
    """Every mutual fund buy and sell. This table is the source of truth for holdings."""

    __tablename__ = "transactions"
    __table_args__ = (
        CheckConstraint("txn_type IN ('BUY', 'SELL')", name="ck_transactions_type"),
        CheckConstraint("amount > 0 AND nav > 0 AND units > 0", name="ck_transactions_positive"),
        Index("ix_transactions_user_scheme_date", "user_id", "scheme_code", "txn_date"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    scheme_code = Column(Integer, ForeignKey("mutual_funds.scheme_code"), nullable=False)
    sip_id = Column(Integer, ForeignKey("sips.id"), index=True)  # empty = one-off transaction
    txn_type = Column(String, nullable=False)
    txn_date = Column(Date, nullable=False)  # the date the user chose
    nav_date = Column(Date)  # the date whose NAV applied (later than txn_date after a holiday)
    amount = Column(MONEY, nullable=False)
    nav = Column(PRICE, nullable=False)
    units = Column(UNITS, nullable=False)
    created_at = Column(DateTime(timezone=True), server_default=func.now())
