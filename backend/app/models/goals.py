from sqlalchemy import Boolean, CheckConstraint, Column, Date, DateTime, ForeignKey, Index, Integer, String, func

from app.db.base import Base
from app.models.public_id import HasPublicId
from app.models.types import MONEY, RATE


class Goals(HasPublicId, Base):
    """Something the user saves for: an amount of money by a date."""

    __tablename__ = "goals"
    __table_args__ = (
        CheckConstraint("target_amount > 0", name="ck_goals_target"),
        CheckConstraint("monthly >= 0", name="ck_goals_monthly"),
        CheckConstraint("monthly_in IN ('SHARES', 'DEBT', 'GOLD', 'CASH', 'OTHER')", name="ck_goals_monthly_in"),
        Index("ix_goals_user_id", "user_id"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    kind = Column(String, nullable=False)  # HOUSE, TRAVEL and so on, see GoalKind
    name = Column(String, nullable=False)
    target_amount = Column(MONEY, nullable=False)  # in the money of `priced_on`
    priced_on = Column(Date, nullable=False)
    target_date = Column(Date, nullable=False)
    inflation = Column(RATE, nullable=False)  # percent a year by which its price rises
    monthly = Column(MONEY, nullable=False, server_default="0", default=0)  # besides SIPs and other linked payments
    monthly_in = Column(String, nullable=False, server_default="DEBT", default="DEBT")  # what that money goes into
    priority = Column(Integer, nullable=False)  # the lowest comes first
    done_on = Column(Date)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class GoalLinks(HasPublicId, Base):
    """What counts for a goal: a share of a fund, stock or other investment, or an amount in an account."""

    __tablename__ = "goal_links"
    __table_args__ = (
        CheckConstraint(
            "num_nonnulls(scheme_code, stock_id, investment_id, account_id) = 1", name="ck_goal_links_one_thing"
        ),
        CheckConstraint("(account_id IS NULL) = (amount IS NULL)", name="ck_goal_links_amount"),
        CheckConstraint("(account_id IS NULL) = (share IS NOT NULL)", name="ck_goal_links_share"),
        CheckConstraint("amount > 0", name="ck_goal_links_amount_positive"),
        CheckConstraint("share > 0 AND share <= 100", name="ck_goal_links_share_range"),
        Index("ix_goal_links_goal_id", "goal_id"),
        Index("ix_goal_links_investment_id", "investment_id"),
        Index("ix_goal_links_account_id", "account_id"),
    )

    id = Column(Integer, primary_key=True)
    goal_id = Column(Integer, ForeignKey("goals.id", ondelete="CASCADE"), nullable=False)
    scheme_code = Column(Integer, ForeignKey("mutual_funds.scheme_code"))
    stock_id = Column(Integer, ForeignKey("stocks.id"))
    investment_id = Column(Integer, ForeignKey("investments.id", ondelete="CASCADE"))
    account_id = Column(Integer, ForeignKey("accounts.id", ondelete="CASCADE"))
    share = Column(RATE)  # percent of what is held
    amount = Column(MONEY)  # rupees of the balance
    # SIPs and other regular payments into it count too, in the same share
    counts_regular = Column(Boolean, nullable=False, server_default="true", default=True)
    # What had been sold of it, in rupees, when the user last said where that money went
    sold_seen = Column(MONEY, nullable=False, server_default="0", default=0)


class ReturnAssumptions(Base):
    """What the user expects each kind of investment to bring, in percent a year."""

    __tablename__ = "return_assumptions"

    user_id = Column(Integer, ForeignKey("users.id"), primary_key=True)
    shares = Column(RATE, nullable=False)
    debt = Column(RATE, nullable=False)
    gold = Column(RATE, nullable=False)
    cash = Column(RATE, nullable=False)
    other = Column(RATE, nullable=False)
