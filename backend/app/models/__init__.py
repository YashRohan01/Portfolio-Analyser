"""Importing this package registers every table with Base.metadata (Alembic needs that)."""

from app.models.fund_portfolios import FundHoldings, FundPortfolioLinks, FundPortfolios
from app.models.holdings import Holdings
from app.models.investments import InvestmentEntries, Investments, WorldPrices
from app.models.mutual_funds import Mutual_Funds
from app.models.refresh_tokens import RefreshTokens
from app.models.sips import SIPS, SipInstallments
from app.models.stocks import StockEvents, StockPrices, Stocks, StockTransactions
from app.models.transactions import Transactions
from app.models.users import Users

__all__ = [
    "SIPS",
    "FundHoldings",
    "FundPortfolioLinks",
    "FundPortfolios",
    "Holdings",
    "InvestmentEntries",
    "Investments",
    "Mutual_Funds",
    "RefreshTokens",
    "SipInstallments",
    "StockEvents",
    "StockPrices",
    "StockTransactions",
    "Stocks",
    "Transactions",
    "Users",
    "WorldPrices",
]
