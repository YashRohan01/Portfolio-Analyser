"""Entry load of SIPs that began before August 2009

Only adds to what is there. SIPs saved before this have none until it is set.

Revision ID: b3c4d5e6f7a8
Revises: e1f2a3b4c5d6
Create Date: 2026-12-27 16:45:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "b3c4d5e6f7a8"
down_revision: Union[str, Sequence[str], None] = "e1f2a3b4c5d6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("""
        ALTER TABLE sips
            ADD COLUMN entry_load NUMERIC(7, 4),
            ADD CONSTRAINT ck_sips_entry_load CHECK (entry_load > 0 AND entry_load < 10)
    """)


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("ALTER TABLE sips DROP COLUMN entry_load")
