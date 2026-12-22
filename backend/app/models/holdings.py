from sqlalchemy import Column, DateTime, ForeignKey, Integer, UniqueConstraint, func

from app.db.base import Base
from app.models.types import MONEY, PRICE, UNITS


class Holdings(Base):
    """A summary of transactions kept for fast reads. It can always be rebuilt from them."""

    __tablename__ = "holdings"
    __table_args__ = (UniqueConstraint("user_id", "scheme_code", name="uq_holdings_user_scheme"),)

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    scheme_code = Column(Integer, ForeignKey("mutual_funds.scheme_code"), nullable=False)
    total_units = Column(UNITS)
    invested_amount = Column(MONEY)
    avg_nav = Column(PRICE)
    updated_at = Column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())
