"""Exact decimals, real dates, Google login and refresh tokens

Existing rows are converted in place. Nothing is dropped.

Revision ID: a1f0c2d3e401
Revises: 8f24d3148d92
Create Date: 2026-12-22 18:30:00

"""
from typing import Sequence, Union

from alembic import op

revision: str = "a1f0c2d3e401"
down_revision: Union[str, Sequence[str], None] = "8f24d3148d92"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

MONEY, UNITS, PRICE = "NUMERIC(20,2)", "NUMERIC(24,6)", "NUMERIC(20,6)"

DECIMALS = {
    "mutual_funds": {"latest_nav": PRICE},
    "holdings": {"total_units": UNITS, "invested_amount": MONEY, "avg_nav": PRICE},
    "sips": {"amount": MONEY},
    "transactions": {"amount": MONEY, "nav": PRICE, "units": UNITS},
}
DATES = {
    "mutual_funds": ["latest_nav_date"],
    "sips": ["start_date", "end_date"],
    "transactions": ["txn_date"],
}
TABLES = ["users", "mutual_funds", "holdings", "sips", "transactions", "refresh_tokens"]


def upgrade() -> None:
    """Upgrade schema."""
    for table, columns in DECIMALS.items():
        for column, new_type in columns.items():
            op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} TYPE {new_type} USING {column}::numeric")
    for table, columns in DATES.items():
        for column in columns:
            op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} TYPE DATE USING {column}::date")

    op.execute("ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL")
    op.execute("ALTER TABLE users ADD COLUMN google_sub VARCHAR UNIQUE")

    op.execute("ALTER TABLE holdings ALTER COLUMN updated_at TYPE TIMESTAMPTZ USING updated_at AT TIME ZONE 'UTC'")
    op.execute("ALTER TABLE holdings ALTER COLUMN updated_at SET DEFAULT now()")
    op.execute("ALTER TABLE holdings ADD CONSTRAINT uq_holdings_user_scheme UNIQUE (user_id, scheme_code)")

    op.execute("ALTER TABLE transactions ADD COLUMN nav_date DATE")
    op.execute("ALTER TABLE transactions ADD COLUMN created_at TIMESTAMPTZ DEFAULT now()")
    for column in ("txn_type", "txn_date", "amount", "nav", "units"):
        op.execute(f"ALTER TABLE transactions ALTER COLUMN {column} SET NOT NULL")
    op.execute("ALTER TABLE transactions ADD CONSTRAINT ck_transactions_type CHECK (txn_type IN ('BUY', 'SELL'))")
    op.execute(
        "ALTER TABLE transactions ADD CONSTRAINT ck_transactions_positive "
        "CHECK (amount > 0 AND nav > 0 AND units > 0)"
    )
    op.execute("CREATE INDEX ix_transactions_user_scheme_date ON transactions (user_id, scheme_code, txn_date)")
    op.execute("CREATE INDEX ix_transactions_sip_id ON transactions (sip_id)")

    op.execute("""
        CREATE TABLE refresh_tokens (
            id          SERIAL PRIMARY KEY,
            user_id     INTEGER NOT NULL REFERENCES users(id),
            token_hash  VARCHAR(64) NOT NULL UNIQUE,
            expires_at  TIMESTAMPTZ NOT NULL,
            revoked_at  TIMESTAMPTZ,
            created_at  TIMESTAMPTZ DEFAULT now()
        )
    """)
    op.execute("CREATE INDEX ix_refresh_tokens_user_id ON refresh_tokens (user_id)")

    # Closes Supabase's public Data API. The app connects as the table owner, so it is not affected.
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    """Downgrade schema. Fails, rather than deleting accounts, if Google-only users exist."""
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} DISABLE ROW LEVEL SECURITY")
    op.execute("DROP TABLE refresh_tokens")
    op.execute("DROP INDEX ix_transactions_sip_id")
    op.execute("DROP INDEX ix_transactions_user_scheme_date")
    op.execute("ALTER TABLE transactions DROP CONSTRAINT ck_transactions_positive")
    op.execute("ALTER TABLE transactions DROP CONSTRAINT ck_transactions_type")
    for column in ("txn_type", "txn_date", "amount", "nav", "units"):
        op.execute(f"ALTER TABLE transactions ALTER COLUMN {column} DROP NOT NULL")
    op.execute("ALTER TABLE transactions DROP COLUMN created_at")
    op.execute("ALTER TABLE transactions DROP COLUMN nav_date")
    op.execute("ALTER TABLE holdings DROP CONSTRAINT uq_holdings_user_scheme")
    op.execute("ALTER TABLE holdings ALTER COLUMN updated_at DROP DEFAULT")
    op.execute("ALTER TABLE holdings ALTER COLUMN updated_at TYPE TIMESTAMP USING updated_at AT TIME ZONE 'UTC'")
    op.execute("ALTER TABLE users ALTER COLUMN password_hash SET NOT NULL")
    op.execute("ALTER TABLE users DROP COLUMN google_sub")
    for table, columns in DATES.items():
        for column in columns:
            op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} TYPE TIMESTAMP USING {column}::timestamp")
    for table, columns in DECIMALS.items():
        for column in columns:
            op.execute(f"ALTER TABLE {table} ALTER COLUMN {column} TYPE DOUBLE PRECISION")
