"""Remember which new accounts still have to confirm their email

One new column that starts as "no" for everybody, so all accounts that are there now work as before.

Revision ID: a1c2e3f4b5d6
Revises: f1a2b3c4d5e6
Create Date: 2026-12-23 20:05:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "a1c2e3f4b5d6"
down_revision: Union[str, Sequence[str], None] = "f1a2b3c4d5e6"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("ALTER TABLE users ADD COLUMN awaits_confirmation BOOLEAN NOT NULL DEFAULT false")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("ALTER TABLE users DROP COLUMN awaits_confirmation")
