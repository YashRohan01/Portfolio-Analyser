"""What each mutual fund holds

Revision ID: f6e5d4c3b708
Revises: e5d4c3b2a607
Create Date: 2026-12-22 23:20:00

"""
from typing import Sequence, Union

from alembic import op

revision: str = "f6e5d4c3b708"
down_revision: Union[str, Sequence[str], None] = "e5d4c3b2a607"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    # One row per scheme. Its direct and regular plans hold the same things, so they share it.
    op.execute("""
        CREATE TABLE fund_portfolios (
            id          SERIAL PRIMARY KEY,
            source_id   VARCHAR NOT NULL UNIQUE,
            name        VARCHAR NOT NULL,
            month       VARCHAR(7) NOT NULL,
            mark        VARCHAR NOT NULL,
            assets      JSONB NOT NULL,
            market_cap  JSONB NOT NULL,
            source_url  VARCHAR,
            fetched_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        )
    """)
    op.execute("""
        CREATE TABLE fund_portfolio_links (
            scheme_code   INTEGER PRIMARY KEY REFERENCES mutual_funds(scheme_code),
            portfolio_id  INTEGER NOT NULL REFERENCES fund_portfolios(id) ON DELETE CASCADE
        )
    """)
    op.execute("CREATE INDEX ix_fund_portfolio_links_portfolio_id ON fund_portfolio_links (portfolio_id)")
    op.execute("""
        CREATE TABLE fund_holdings (
            id            SERIAL PRIMARY KEY,
            portfolio_id  INTEGER NOT NULL REFERENCES fund_portfolios(id) ON DELETE CASCADE,
            position      INTEGER NOT NULL,
            name          VARCHAR NOT NULL,
            isin          VARCHAR,
            industry      VARCHAR,
            asset         VARCHAR NOT NULL,
            weight        NUMERIC(9,4) NOT NULL,
            cap           VARCHAR,
            CONSTRAINT uq_fund_holdings_position UNIQUE (portfolio_id, position)
        )
    """)
    op.execute("CREATE INDEX ix_fund_holdings_isin ON fund_holdings (isin)")
    for table in ("fund_portfolios", "fund_portfolio_links", "fund_holdings"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("DROP TABLE fund_holdings")
    op.execute("DROP TABLE fund_portfolio_links")
    op.execute("DROP TABLE fund_portfolios")
