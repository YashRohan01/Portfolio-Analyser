from sqlalchemy import (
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
from app.models.types import MONEY, PRICE


class Stocks(Base):
    """A stock or ETF that somebody has traded."""

    __tablename__ = "stocks"
    __table_args__ = (
        CheckConstraint("exchange IN ('NSE', 'BSE')", name="ck_stocks_exchange"),
        CheckConstraint("kind IN ('STOCK', 'ETF')", name="ck_stocks_kind"),
    )

    id = Column(Integer, primary_key=True)
    symbol = Column(String, nullable=False, unique=True)  # as Yahoo writes it: RELIANCE.NS, RELIANCE.BO
    name = Column(String, nullable=False)
    exchange = Column(String, nullable=False)
    kind = Column(String, nullable=False)
    sector = Column(String)
    checked_at = Column(DateTime(timezone=True))  # when prices were last fetched
    has_opens = Column(Boolean, nullable=False, server_default="false", default=False)  # for its whole history


class StockPrices(Base):
    """End of day prices, written in today's shares: older ones are already divided by later splits."""

    __tablename__ = "stock_prices"
    __table_args__ = (
        CheckConstraint("close > 0", name="ck_stock_prices_positive"),
        CheckConstraint("open > 0", name="ck_stock_prices_open"),
    )

    stock_id = Column(Integer, ForeignKey("stocks.id", ondelete="CASCADE"), primary_key=True)
    price_date = Column(Date, primary_key=True)
    close = Column(PRICE, nullable=False)
    open = Column(PRICE)  # empty on the few days Yahoo doesn't have it


class StockEvents(Base):
    """Splits and bonuses (value = new shares per old share) and dividends (value = rupees per share of today)."""

    __tablename__ = "stock_events"
    __table_args__ = (
        CheckConstraint("kind IN ('SPLIT', 'DIVIDEND')", name="ck_stock_events_kind"),
        CheckConstraint("value > 0", name="ck_stock_events_positive"),
    )

    stock_id = Column(Integer, ForeignKey("stocks.id", ondelete="CASCADE"), primary_key=True)
    ex_date = Column(Date, primary_key=True)
    kind = Column(String, primary_key=True)
    value = Column(Numeric(24, 10), nullable=False)


class StockTransactions(HasPublicId, Base):
    """Buys and sells exactly as on the contract note. Splits are applied when reading, never here."""

    __tablename__ = "stock_transactions"
    __table_args__ = (
        CheckConstraint("txn_type IN ('BUY', 'SELL')", name="ck_stock_transactions_type"),
        CheckConstraint("quantity > 0 AND price > 0 AND charges >= 0", name="ck_stock_transactions_positive"),
        Index("ix_stock_transactions_user", "user_id", "stock_id", "trade_date"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    stock_id = Column(Integer, ForeignKey("stocks.id"), nullable=False)
    sip_id = Column(Integer, ForeignKey("sips.id"), index=True)  # empty = one-off transaction
    txn_type = Column(String, nullable=False)
    trade_date = Column(Date, nullable=False)
    quantity = Column(Integer, nullable=False)
    price = Column(PRICE, nullable=False)
    charges = Column(MONEY, nullable=False, server_default="0")  # brokerage, STT, stamp duty and the rest
    account_id = Column(Integer, ForeignKey("accounts.id"))  # paid from, or into for a sale
    created_at = Column(DateTime(timezone=True), server_default=func.now())
