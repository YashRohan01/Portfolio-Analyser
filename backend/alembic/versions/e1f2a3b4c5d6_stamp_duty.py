"""Stamp duty taken out of what is paid for a fund

Only adds to what is there. Purchases saved before this keep their units, with no duty.

Revision ID: e1f2a3b4c5d6
Revises: c4d5e6f7a8b9
Create Date: 2026-12-27 14:30:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "e1f2a3b4c5d6"
down_revision: Union[str, Sequence[str], None] = "c4d5e6f7a8b9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("""
        ALTER TABLE transactions
            ADD COLUMN charges NUMERIC(20, 2) NOT NULL DEFAULT 0,
            ADD CONSTRAINT ck_transactions_charges CHECK (charges >= 0 AND charges < amount)
    """)
    op.execute("""
        ALTER TABLE sip_installments
            ADD COLUMN custom_invested NUMERIC(20, 2),
            ADD CONSTRAINT ck_sip_installments_invested CHECK (custom_invested > 0)
    """)


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("ALTER TABLE sip_installments DROP COLUMN custom_invested")
    op.execute("ALTER TABLE transactions DROP COLUMN charges")
