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
    String,
    Time,
    UniqueConstraint,
    func,
)

from app.db.base import Base
from app.models.public_id import HasPublicId
from app.models.types import MONEY


class Accounts(HasPublicId, Base):
    """A place money is kept or owed: a bank account, credit card, UPI wallet or cash."""

    __tablename__ = "accounts"
    __table_args__ = (
        CheckConstraint(
            "type IN ('SAVINGS', 'SALARY', 'CURRENT', 'CREDIT_CARD', 'WALLET', 'CASH')", name="ck_accounts_type"
        ),
        CheckConstraint("statement_day BETWEEN 1 AND 31 AND due_day BETWEEN 1 AND 31", name="ck_accounts_days"),
        CheckConstraint("credit_limit > 0", name="ck_accounts_limit"),
        CheckConstraint(
            "card_shows = 'OWED' OR (card_shows = 'LEFT' AND credit_limit IS NOT NULL)", name="ck_accounts_card_shows"
        ),
        CheckConstraint("color ~ '^#[0-9A-F]{6}$'", name="ck_accounts_color"),
        Index("ix_accounts_user_id", "user_id"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    type = Column(String, nullable=False)
    name = Column(String, nullable=False)
    bank = Column(String)
    last4 = Column(String(4))
    color = Column(String(7))  # picked by the user, such as #E5484D; empty = the app picks one
    upi_ids = Column(JSON, nullable=False, server_default="[]")
    opening_balance = Column(MONEY, nullable=False)  # less than zero when it is owed, as on a credit card
    # The day of the opening balance; earlier movements don't change it. Empty when the user gave none: then every
    # movement counts, and balance_service works out what the account began with
    opened_on = Column(Date)
    low_balance = Column(MONEY)  # warn below this
    credit_limit = Column(MONEY)
    card_shows = Column(String, nullable=False, server_default="OWED", default="OWED")  # or LEFT, of the limit
    statement_day = Column(Integer)
    due_day = Column(Integer)
    closed_on = Column(Date)
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class Categories(HasPublicId, Base):
    """Every user has a copy of the built-in ones (those with a key), so renaming one changes only theirs.

    One with a parent is a subcategory. Transactions and rules point at a subcategory, or at a main category when
    nothing more is known."""

    __tablename__ = "categories"
    __table_args__ = (
        UniqueConstraint("user_id", "key", name="uq_categories_key"),
        CheckConstraint("kind IN ('EXPENSE', 'INCOME')", name="ck_categories_kind"),
        CheckConstraint("parent_id <> id", name="ck_categories_parent"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    parent_id = Column(Integer, ForeignKey("categories.id"))
    key = Column(String)
    # From when expenses and income had their own categories. They share all of them now, so nothing reads it.
    kind = Column(String, nullable=False, default="EXPENSE")
    name = Column(String, nullable=False)
    is_hidden = Column(Boolean, nullable=False, server_default="false", default=False)


class AccountEntries(HasPublicId, Base):
    """Money in, out or between accounts, from a form, by voice or from a statement. A transfer is one row for both."""

    __tablename__ = "account_entries"
    __table_args__ = (
        CheckConstraint("kind IN ('EXPENSE', 'INCOME', 'TRANSFER', 'CORRECTION')", name="ck_account_entries_kind"),
        CheckConstraint("source IN ('TYPED', 'VOICE', 'STATEMENT', 'RECURRING')", name="ck_account_entries_source"),
        CheckConstraint("amount > 0 OR (kind = 'CORRECTION' AND amount <> 0)", name="ck_account_entries_amount"),
        CheckConstraint(
            "(kind = 'TRANSFER') = (to_account_id IS NOT NULL) AND to_account_id <> account_id",
            name="ck_account_entries_transfer",
        ),
        Index("ix_account_entries_user_date", "user_id", "entry_date"),
        Index("ix_account_entries_account_id", "account_id"),
        Index("ix_account_entries_to_account_id", "to_account_id"),
        Index("ix_account_entries_recurring_id", "recurring_id"),
        Index("ix_account_entries_payee", "user_id", "payee_key"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    account_id = Column(Integer, ForeignKey("accounts.id"), nullable=False)
    to_account_id = Column(Integer, ForeignKey("accounts.id"))
    kind = Column(String, nullable=False)
    entry_date = Column(Date, nullable=False)
    entry_time = Column(Time)  # in Indian time; empty when nobody knows it, such as from a statement
    amount = Column(MONEY, nullable=False)  # only a correction can be less than zero
    payee = Column(String)
    payee_key = Column(String)  # the payee in plain words, for matching
    category_id = Column(Integer, ForeignKey("categories.id"))
    note = Column(String)
    source = Column(String, nullable=False, server_default="TYPED", default="TYPED")
    recurring_id = Column(Integer, ForeignKey("recurring_payments.id", ondelete="SET NULL"))  # what made it
    created_at = Column(DateTime(timezone=True), server_default=func.now())


class PayeeRules(HasPublicId, Base):
    """What the user answered about a payee, or a word that always means one category."""

    __tablename__ = "payee_rules"
    __table_args__ = (
        UniqueConstraint("user_id", "kind", "match", "pattern", name="uq_payee_rules_pattern"),
        CheckConstraint("kind IN ('EXPENSE', 'INCOME')", name="ck_payee_rules_kind"),
        CheckConstraint("match IN ('PAYEE', 'KEYWORD')", name="ck_payee_rules_match"),
        CheckConstraint("match = 'PAYEE' OR category_id IS NOT NULL", name="ck_payee_rules_ask"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    kind = Column(String, nullable=False)
    match = Column(String, nullable=False)
    pattern = Column(String, nullable=False)  # in plain words
    label = Column(String, nullable=False)  # as the user wrote it
    category_id = Column(Integer, ForeignKey("categories.id"))  # empty = ask each time
    created_at = Column(DateTime(timezone=True), server_default=func.now())
