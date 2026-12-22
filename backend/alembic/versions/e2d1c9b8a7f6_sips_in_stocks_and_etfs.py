"""SIPs in stocks and ETFs

A SIP buys either a fund or a stock. The SIPs that are already there keep their fund.

Revision ID: e2d1c9b8a7f6
Revises: d1c9b8a7f6e5
Create Date: 2026-12-23 04:30:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "e2d1c9b8a7f6"
down_revision: Union[str, Sequence[str], None] = "d1c9b8a7f6e5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("ALTER TABLE sips ALTER COLUMN scheme_code DROP NOT NULL")
    op.execute("ALTER TABLE sips ADD COLUMN stock_id INTEGER REFERENCES stocks (id)")
    op.execute("ALTER TABLE sips ADD CONSTRAINT ck_sips_one_asset CHECK (num_nonnulls(scheme_code, stock_id) = 1)")
    op.execute("ALTER TABLE stock_transactions ADD COLUMN sip_id INTEGER REFERENCES sips (id)")
    op.execute("CREATE INDEX ix_stock_transactions_sip_id ON stock_transactions (sip_id)")
    op.execute(
        "ALTER TABLE sip_installments ADD COLUMN stock_transaction_id INTEGER UNIQUE "
        "REFERENCES stock_transactions (id) ON DELETE SET NULL"
    )


def downgrade() -> None:
    """Downgrade schema. The database refuses it while there are SIPs in stocks, so none is lost."""
    op.execute("ALTER TABLE sip_installments DROP COLUMN stock_transaction_id")
    op.execute("ALTER TABLE stock_transactions DROP COLUMN sip_id")
    op.execute("ALTER TABLE sips DROP CONSTRAINT ck_sips_one_asset")
    op.execute("ALTER TABLE sips DROP COLUMN stock_id")
    op.execute("ALTER TABLE sips ALTER COLUMN scheme_code SET NOT NULL")
