"""Stocks and ETFs

Revision ID: c3b2a1f0d405
Revises: b2a1d3e4f502
Create Date: 2026-12-22 21:00:00

"""
from typing import Sequence, Union

from alembic import op

revision: str = "c3b2a1f0d405"
down_revision: Union[str, Sequence[str], None] = "b2a1d3e4f502"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ("stocks", "stock_prices", "stock_events", "stock_transactions")


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("""
        CREATE TABLE stocks (
            id          SERIAL PRIMARY KEY,
            symbol      VARCHAR NOT NULL UNIQUE,
            name        VARCHAR NOT NULL,
            exchange    VARCHAR NOT NULL,
            kind        VARCHAR NOT NULL,
            sector      VARCHAR,
            checked_at  TIMESTAMPTZ,
            CONSTRAINT ck_stocks_exchange CHECK (exchange IN ('NSE', 'BSE')),
            CONSTRAINT ck_stocks_kind CHECK (kind IN ('STOCK', 'ETF'))
        )
    """)
    op.execute("""
        CREATE TABLE stock_prices (
            stock_id    INTEGER NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
            price_date  DATE NOT NULL,
            close       NUMERIC(20,6) NOT NULL,
            PRIMARY KEY (stock_id, price_date),
            CONSTRAINT ck_stock_prices_positive CHECK (close > 0)
        )
    """)
    op.execute("""
        CREATE TABLE stock_events (
            stock_id    INTEGER NOT NULL REFERENCES stocks(id) ON DELETE CASCADE,
            ex_date     DATE NOT NULL,
            kind        VARCHAR NOT NULL,
            value       NUMERIC(24,10) NOT NULL,
            PRIMARY KEY (stock_id, ex_date, kind),
            CONSTRAINT ck_stock_events_kind CHECK (kind IN ('SPLIT', 'DIVIDEND')),
            CONSTRAINT ck_stock_events_positive CHECK (value > 0)
        )
    """)
    op.execute("""
        CREATE TABLE stock_transactions (
            id          SERIAL PRIMARY KEY,
            user_id     INTEGER NOT NULL REFERENCES users(id),
            stock_id    INTEGER NOT NULL REFERENCES stocks(id),
            txn_type    VARCHAR NOT NULL,
            trade_date  DATE NOT NULL,
            quantity    INTEGER NOT NULL,
            price       NUMERIC(20,6) NOT NULL,
            charges     NUMERIC(20,2) NOT NULL DEFAULT 0,
            created_at  TIMESTAMPTZ DEFAULT now(),
            CONSTRAINT ck_stock_transactions_type CHECK (txn_type IN ('BUY', 'SELL')),
            CONSTRAINT ck_stock_transactions_positive CHECK (quantity > 0 AND price > 0 AND charges >= 0)
        )
    """)
    op.execute("CREATE INDEX ix_stock_transactions_user ON stock_transactions (user_id, stock_id, trade_date)")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    """Downgrade schema."""
    for table in reversed(TABLES):
        op.execute(f"DROP TABLE {table}")
