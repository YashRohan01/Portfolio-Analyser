from sqlalchemy import BigInteger, Column, ForeignKey, Integer

from app.db.base import Base

# The tables that an everyday expense changes. They raise `version` and leave `assets_version` as it is.
SPENDING_TABLES = (
    "account_entries",
    "activities",
    "categories",
    "family_privacy",
    "goal_links",
    "goals",
    "payee_rules",
    "return_assumptions",
    "statement_imports",
    "statement_lines",
)


class DataVersions(Base):
    """Rises whenever something of the user changes. The database counts by itself (see the triggers in the migration),
    so an answer that was kept with a version is right for as long as the user is at that version."""

    __tablename__ = "data_versions"

    user_id = Column(Integer, ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    version = Column(BigInteger, nullable=False)
    # The same, except for spending: transactions of the accounts, categories, rules, goals and statements
    assets_version = Column(BigInteger, nullable=False)
