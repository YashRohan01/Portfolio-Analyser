from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    func,
)

from app.db.base import Base
from app.models.public_id import HasPublicId
from app.models.types import MONEY


class StatementImports(HasPublicId, Base):
    """A bank or card statement the user gave. The file and its password are never kept, only the lines in it."""

    __tablename__ = "statement_imports"
    __table_args__ = (
        CheckConstraint("status IN ('REVIEW', 'SAVED')", name="ck_statement_imports_status"),
        Index("ix_statement_imports_user", "user_id"),
        Index("ix_statement_imports_account", "account_id"),
    )

    id = Column(Integer, primary_key=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    account_id = Column(Integer, ForeignKey("accounts.id"), nullable=False)
    file_name = Column(String, nullable=False)
    status = Column(String, nullable=False, server_default="REVIEW", default="REVIEW")
    since = Column(Date, nullable=False)
    until = Column(Date, nullable=False)
    opening_balance = Column(MONEY)  # as the bank prints it; empty when the statement has no running balance
    closing_balance = Column(MONEY)
    unread = Column(Integer, nullable=False, server_default="0")  # lines that could not be read
    breaks = Column(Integer, nullable=False, server_default="0")  # places where the running balance does not follow
    names_account = Column(Boolean)  # whether the account's last four digits are in it; empty when not known
    # When the account was made to start with this statement: what it started with before
    old_opening_balance = Column(MONEY)
    old_opened_on = Column(Date)
    # Keeps the balance of that day as it was, while the months in between are still missing
    correction_id = Column(Integer, ForeignKey("account_entries.id", ondelete="SET NULL"))
    saved_at = Column(DateTime(timezone=True))
    created_at = Column(DateTime(timezone=True), nullable=False, server_default=func.now())


class StatementLines(HasPublicId, Base):
    """One line of a statement, how it was sorted, and the transaction it became."""

    __tablename__ = "statement_lines"
    __table_args__ = (
        CheckConstraint("kind IN ('EXPENSE', 'INCOME', 'TRANSFER')", name="ck_statement_lines_kind"),
        CheckConstraint("amount <> 0", name="ck_statement_lines_amount"),
        Index("ix_statement_lines_import", "import_id", "position"),
        Index("ix_statement_lines_entry", "entry_id"),
        Index("ix_statement_lines_repeats", "repeats_id"),
    )

    id = Column(Integer, primary_key=True)
    import_id = Column(Integer, ForeignKey("statement_imports.id", ondelete="CASCADE"), nullable=False)
    position = Column(Integer, nullable=False)
    line_date = Column(Date, nullable=False)
    description = Column(String, nullable=False)  # as the bank wrote it
    amount = Column(MONEY, nullable=False)  # into the account, or out of it when less than zero
    kind = Column(String, nullable=False)
    payee = Column(String)
    payee_key = Column(String, nullable=False, server_default="")
    category_id = Column(Integer, ForeignKey("categories.id"))
    other_account_id = Column(Integer, ForeignKey("accounts.id"))  # the other side of a transfer
    note = Column(String)  # what the user wrote about it
    reason = Column(String, nullable=False)  # where the category came from
    same_as = Column(String)  # what is already in the app for this line
    # The line of another saved statement that is this same transaction. It is counted there, never here.
    repeats_id = Column(Integer, ForeignKey("statement_lines.id", ondelete="SET NULL"))
    is_left_out = Column(Boolean, nullable=False, server_default="false", default=False)
    entry_id = Column(Integer, ForeignKey("account_entries.id", ondelete="SET NULL"))
