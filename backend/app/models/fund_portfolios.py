from sqlalchemy import Column, DateTime, ForeignKey, Integer, Numeric, String, UniqueConstraint, func
from sqlalchemy.dialects.postgresql import JSONB

from app.db.base import Base


class FundPortfolios(Base):
    """The newest published portfolio of one scheme. All its plans and options share it."""

    __tablename__ = "fund_portfolios"

    id = Column(Integer, primary_key=True)
    source_id = Column(String, nullable=False, unique=True)
    name = Column(String, nullable=False)
    month = Column(String(7), nullable=False)  # such as 2026-11
    mark = Column(String, nullable=False)  # changes when the source has something newer
    assets = Column(JSONB, nullable=False)  # percent by kind of asset
    market_cap = Column(JSONB, nullable=False)  # percent in large, mid, small and other companies
    source_url = Column(String)  # the fund house's own document
    fetched_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class FundPortfolioLinks(Base):
    """Which portfolio a scheme code belongs to."""

    __tablename__ = "fund_portfolio_links"

    scheme_code = Column(Integer, ForeignKey("mutual_funds.scheme_code"), primary_key=True, autoincrement=False)
    portfolio_id = Column(Integer, ForeignKey("fund_portfolios.id", ondelete="CASCADE"), nullable=False, index=True)


class FundHoldings(Base):
    """One share, bond or other thing inside a fund."""

    __tablename__ = "fund_holdings"
    __table_args__ = (UniqueConstraint("portfolio_id", "position", name="uq_fund_holdings_position"),)

    id = Column(Integer, primary_key=True)
    portfolio_id = Column(Integer, ForeignKey("fund_portfolios.id", ondelete="CASCADE"), nullable=False)
    position = Column(Integer, nullable=False)  # largest first
    name = Column(String, nullable=False)
    isin = Column(String, index=True)
    industry = Column(String)  # or the credit rating of a bond
    asset = Column(String, nullable=False)  # Equity, Debt, Cash and so on
    weight = Column(Numeric(9, 4), nullable=False)  # percent of the fund
    cap = Column(String)  # Large, Mid or Small
