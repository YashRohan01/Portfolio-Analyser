"""SIPs and investments paid from accounts, and loans

Every new column is empty for what is already there, so nothing changes until the user picks an account.

Revision ID: c9b8a7f6e5d4
Revises: b8a7f6e5d4c9
Create Date: 2026-12-23 03:00:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "c9b8a7f6e5d4"
down_revision: Union[str, Sequence[str], None] = "b8a7f6e5d4c9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

LINKS = (
    ("sips", "account_id"),
    ("transactions", "account_id"),
    ("stock_transactions", "account_id"),
    ("investments", "account_id"),
    ("investments", "closed_account_id"),
    ("investments", "moved_to_id"),
    ("investment_entries", "account_id"),
)


def upgrade() -> None:
    """Upgrade schema."""
    for table, column in LINKS:
        op.execute(f"ALTER TABLE {table} ADD COLUMN {column} INTEGER REFERENCES accounts(id)")
    op.execute("ALTER TABLE sip_installments ADD COLUMN is_failed BOOLEAN NOT NULL DEFAULT false")
    op.execute("""
        CREATE TABLE loans (
            id          SERIAL PRIMARY KEY,
            user_id     INTEGER NOT NULL REFERENCES users(id),
            name        VARCHAR NOT NULL,
            lender      VARCHAR,
            emi         NUMERIC(20,2),
            emi_day     INTEGER,
            account_id  INTEGER REFERENCES accounts(id),
            created_at  TIMESTAMPTZ DEFAULT now(),
            CONSTRAINT ck_loans_emi CHECK (emi > 0 AND emi_day BETWEEN 1 AND 31)
        )
    """)
    op.execute("CREATE INDEX ix_loans_user_id ON loans (user_id)")
    op.execute("""
        CREATE TABLE loan_balances (
            loan_id  INTEGER NOT NULL REFERENCES loans(id) ON DELETE CASCADE,
            on_date  DATE NOT NULL,
            owed     NUMERIC(20,2) NOT NULL,
            PRIMARY KEY (loan_id, on_date),
            CONSTRAINT ck_loan_balances_owed CHECK (owed >= 0)
        )
    """)
    for table in ("loans", "loan_balances"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("DROP TABLE loan_balances")
    op.execute("DROP TABLE loans")
    op.execute("ALTER TABLE sip_installments DROP COLUMN is_failed")
    for table, column in LINKS:
        op.execute(f"ALTER TABLE {table} DROP COLUMN {column}")
