"""Deposits, bonds, metals and accounts

Revision ID: d4c3b2e1f506
Revises: c3b2a1f0d405
Create Date: 2026-12-22 23:00:00

"""
from typing import Sequence, Union

from alembic import op

revision: str = "d4c3b2e1f506"
down_revision: Union[str, Sequence[str], None] = "c3b2a1f0d405"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ("investments", "investment_entries", "world_prices")


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("""
        CREATE TABLE investments (
            id             SERIAL PRIMARY KEY,
            user_id        INTEGER NOT NULL REFERENCES users(id),
            type           VARCHAR NOT NULL,
            name           VARCHAR NOT NULL,
            institution    VARCHAR,
            start_date     DATE,
            maturity_date  DATE,
            amount         NUMERIC(20,2),
            rate           NUMERIC(7,4),
            compounding    INTEGER,
            payout         INTEGER,
            face_value     NUMERIC(20,6),
            details        JSON NOT NULL DEFAULT '{}',
            closed_on      DATE,
            closed_amount  NUMERIC(20,2),
            created_at     TIMESTAMPTZ DEFAULT now(),
            CONSTRAINT ck_investments_closing CHECK ((closed_on IS NULL) = (closed_amount IS NULL))
        )
    """)
    op.execute("CREATE INDEX ix_investments_user ON investments (user_id)")
    op.execute("""
        CREATE TABLE investment_entries (
            id             SERIAL PRIMARY KEY,
            investment_id  INTEGER NOT NULL REFERENCES investments(id) ON DELETE CASCADE,
            kind           VARCHAR NOT NULL,
            entry_date     DATE NOT NULL,
            amount         NUMERIC(20,2),
            quantity       NUMERIC(24,6),
            price          NUMERIC(20,6),
            charges        NUMERIC(20,2) NOT NULL DEFAULT 0,
            rate           NUMERIC(7,4),
            label          VARCHAR,
            monthly        BOOLEAN NOT NULL DEFAULT false,
            until          DATE,
            CONSTRAINT ck_investment_entries_kind
                CHECK (kind IN ('DEPOSIT', 'WITHDRAW', 'BUY', 'SELL', 'VALUE', 'RATE', 'INCOME')),
            CONSTRAINT ck_investment_entries_trade
                CHECK (kind NOT IN ('BUY', 'SELL') OR (quantity > 0 AND price > 0)),
            CONSTRAINT ck_investment_entries_positive CHECK (amount >= 0 AND charges >= 0)
        )
    """)
    op.execute("CREATE INDEX ix_investment_entries_investment ON investment_entries (investment_id, entry_date)")
    op.execute("""
        CREATE TABLE world_prices (
            symbol      VARCHAR NOT NULL,
            price_date  DATE NOT NULL,
            close       NUMERIC(20,6) NOT NULL,
            PRIMARY KEY (symbol, price_date)
        )
    """)
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    """Downgrade schema."""
    for table in ("world_prices", "investment_entries", "investments"):
        op.execute(f"DROP TABLE {table}")
