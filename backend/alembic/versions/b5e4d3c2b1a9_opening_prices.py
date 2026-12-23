"""Opening prices of stocks and ETFs, and the time of day a SIP buys

The opening prices are filled in the next time a stock is updated. The SIPs that are already there keep buying
at the closing price.

Revision ID: b5e4d3c2b1a9
Revises: d8c7b6a5f4e3
Create Date: 2026-12-23 10:00:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "b5e4d3c2b1a9"
down_revision: Union[str, Sequence[str], None] = "d8c7b6a5f4e3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("ALTER TABLE stock_prices ADD COLUMN open NUMERIC(20, 6)")
    op.execute("ALTER TABLE stock_prices ADD CONSTRAINT ck_stock_prices_open CHECK (open > 0)")
    op.execute("ALTER TABLE stocks ADD COLUMN has_opens BOOLEAN DEFAULT false NOT NULL")
    op.execute("ALTER TABLE sips ADD COLUMN price_at VARCHAR DEFAULT 'CLOSE' NOT NULL")
    op.execute("ALTER TABLE sips ADD COLUMN price_time TIME WITHOUT TIME ZONE")
    op.execute("ALTER TABLE sips ADD CONSTRAINT ck_sips_price_at CHECK (price_at IN ('OPEN', 'CLOSE', 'CUSTOM'))")
    op.execute(
        "ALTER TABLE sips ADD CONSTRAINT ck_sips_price_time CHECK ((price_at = 'CUSTOM') = (price_time IS NOT NULL))"
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("ALTER TABLE sips DROP COLUMN price_time, DROP COLUMN price_at")
    op.execute("ALTER TABLE stocks DROP COLUMN has_opens")
    op.execute("ALTER TABLE stock_prices DROP COLUMN open")
