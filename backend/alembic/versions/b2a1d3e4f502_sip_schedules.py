"""SIP frequency and purchase dates

Revision ID: b2a1d3e4f502
Revises: a1f0c2d3e401
Create Date: 2026-12-22 19:30:00

"""
from typing import Sequence, Union

from alembic import op

revision: str = "b2a1d3e4f502"
down_revision: Union[str, Sequence[str], None] = "a1f0c2d3e401"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("ALTER TABLE sips ADD COLUMN interval_count INTEGER NOT NULL DEFAULT 1")
    op.execute("ALTER TABLE sips ADD COLUMN interval_unit VARCHAR NOT NULL DEFAULT 'MONTH'")
    op.execute("ALTER TABLE sips ADD COLUMN paused_on DATE")
    op.execute("ALTER TABLE sips ADD COLUMN created_at TIMESTAMPTZ DEFAULT now()")
    op.execute("CREATE INDEX ix_sips_user_id ON sips (user_id)")
    op.execute("""
        CREATE TABLE sip_installments (
            id              SERIAL PRIMARY KEY,
            sip_id          INTEGER NOT NULL REFERENCES sips(id) ON DELETE CASCADE,
            sequence        INTEGER NOT NULL,
            purchase_date   DATE NOT NULL,
            amount          NUMERIC(20,2),
            status          VARCHAR NOT NULL,
            transaction_id  INTEGER UNIQUE REFERENCES transactions(id) ON DELETE SET NULL,
            CONSTRAINT uq_sip_installments_date UNIQUE (sip_id, purchase_date),
            CONSTRAINT ck_sip_installments_status CHECK (status IN ('SCHEDULED', 'POSTED', 'SKIPPED')),
            CONSTRAINT ck_sip_installments_amount CHECK (amount > 0)
        )
    """)
    op.execute("CREATE INDEX ix_sip_installments_due ON sip_installments (status, purchase_date)")
    op.execute("ALTER TABLE sip_installments ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("DROP TABLE sip_installments")
    op.execute("DROP INDEX ix_sips_user_id")
    op.execute("ALTER TABLE sips DROP COLUMN created_at")
    op.execute("ALTER TABLE sips DROP COLUMN paused_on")
    op.execute("ALTER TABLE sips DROP COLUMN interval_unit")
    op.execute("ALTER TABLE sips DROP COLUMN interval_count")
