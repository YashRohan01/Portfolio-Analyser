"""Importing this package registers every table with Base.metadata (Alembic needs that)."""

from app.models.accounts import AccountEntries, Accounts, Categories, PayeeRules
from app.models.activities import Activities, ActivityChanges
from app.models.data_versions import DataVersions
from app.models.families import Families, FamilyInvites, FamilyMembers, FamilyPrivacy
from app.models.fund_portfolios import FundHoldings, FundPortfolioLinks, FundPortfolios
from app.models.goals import GoalLinks, Goals, ReturnAssumptions
from app.models.holdings import Holdings
from app.models.investments import InvestmentEntries, Investments, WorldPrices
from app.models.loans import LoanBalances, Loans
from app.models.mutual_funds import Mutual_Funds
from app.models.recurring import RecurringPayments
from app.models.refresh_tokens import RefreshTokens
from app.models.sips import SIPS, SipInstallments
from app.models.statements import StatementImports, StatementLines
from app.models.stocks import StockEvents, StockPrices, Stocks, StockTransactions
from app.models.transactions import Transactions
from app.models.users import Users
from app.models.voice import VoiceRequests

__all__ = [
    "SIPS",
    "AccountEntries",
    "Accounts",
    "Activities",
    "ActivityChanges",
    "Categories",
    "DataVersions",
    "Families",
    "FamilyInvites",
    "FamilyMembers",
    "FamilyPrivacy",
    "FundHoldings",
    "FundPortfolioLinks",
    "FundPortfolios",
    "GoalLinks",
    "Goals",
    "Holdings",
    "InvestmentEntries",
    "Investments",
    "LoanBalances",
    "Loans",
    "Mutual_Funds",
    "PayeeRules",
    "RecurringPayments",
    "RefreshTokens",
    "ReturnAssumptions",
    "SipInstallments",
    "StatementImports",
    "StatementLines",
    "StockEvents",
    "StockPrices",
    "StockTransactions",
    "Stocks",
    "Transactions",
    "Users",
    "VoiceRequests",
    "WorldPrices",
]
