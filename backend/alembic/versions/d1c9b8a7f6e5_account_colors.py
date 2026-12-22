"""A colour for each account

Empty for the accounts that are already there, so nothing changes until the user picks one.

Revision ID: d1c9b8a7f6e5
Revises: c9b8a7f6e5d4
Create Date: 2026-12-23 04:00:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "d1c9b8a7f6e5"
down_revision: Union[str, Sequence[str], None] = "c9b8a7f6e5d4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("ALTER TABLE accounts ADD COLUMN color VARCHAR(7)")
    op.execute("ALTER TABLE accounts ADD CONSTRAINT ck_accounts_color CHECK (color ~ '^#[0-9A-F]{6}$')")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("ALTER TABLE accounts DROP COLUMN color")
