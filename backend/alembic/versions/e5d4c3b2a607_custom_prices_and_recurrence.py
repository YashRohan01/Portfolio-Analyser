"""Custom prices, recurrence on a weekday, and plan names AMFI leaves out

Revision ID: e5d4c3b2a607
Revises: d4c3b2e1f506
Create Date: 2026-12-22 23:10:00

"""
from typing import Sequence, Union

from alembic import op

revision: str = "e5d4c3b2a607"
down_revision: Union[str, Sequence[str], None] = "d4c3b2e1f506"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema. Only adds columns."""
    op.execute("ALTER TABLE mutual_funds ADD COLUMN variant VARCHAR")
    op.execute("ALTER TABLE transactions ADD COLUMN nav_is_custom BOOLEAN NOT NULL DEFAULT FALSE")
    op.execute("ALTER TABLE sips ADD COLUMN repeat_on VARCHAR NOT NULL DEFAULT 'SAME_DAY'")
    op.execute(
        "ALTER TABLE sips ADD CONSTRAINT ck_sips_repeat_on "
        "CHECK (repeat_on IN ('SAME_DAY', 'SAME_WEEKDAY', 'LAST_WEEKDAY'))"
    )
    op.execute("ALTER TABLE sip_installments ADD COLUMN custom_nav NUMERIC(20,6)")
    op.execute("ALTER TABLE sip_installments ADD COLUMN custom_units NUMERIC(24,6)")
    op.execute(
        "ALTER TABLE sip_installments ADD CONSTRAINT ck_sip_installments_custom "
        "CHECK (custom_nav > 0 AND custom_units > 0)"
    )


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("ALTER TABLE sip_installments DROP CONSTRAINT ck_sip_installments_custom")
    op.execute("ALTER TABLE sip_installments DROP COLUMN custom_units")
    op.execute("ALTER TABLE sip_installments DROP COLUMN custom_nav")
    op.execute("ALTER TABLE sips DROP CONSTRAINT ck_sips_repeat_on")
    op.execute("ALTER TABLE sips DROP COLUMN repeat_on")
    op.execute("ALTER TABLE transactions DROP COLUMN nav_is_custom")
    op.execute("ALTER TABLE mutual_funds DROP COLUMN variant")
