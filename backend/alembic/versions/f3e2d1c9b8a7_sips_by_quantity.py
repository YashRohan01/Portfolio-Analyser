"""SIPs that buy a fixed quantity

A SIP buys for the same amount each time, or the same number of units. The SIPs that are already there keep
their amount.

Revision ID: f3e2d1c9b8a7
Revises: e2d1c9b8a7f6
Create Date: 2026-12-23 08:30:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "f3e2d1c9b8a7"
down_revision: Union[str, Sequence[str], None] = "e2d1c9b8a7f6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("ALTER TABLE sips ADD COLUMN quantity NUMERIC(24, 6)")
    op.execute("ALTER TABLE sips ADD CONSTRAINT ck_sips_quantity CHECK (quantity > 0)")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("ALTER TABLE sips DROP COLUMN quantity")
