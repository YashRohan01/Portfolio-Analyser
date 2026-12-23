"""Notes on the lines of a statement

A note goes with the transaction that the line becomes.

Revision ID: c6f5e4d3b2a0
Revises: b5e4d3c2b1a9
Create Date: 2026-12-23 10:35:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "c6f5e4d3b2a0"
down_revision: Union[str, Sequence[str], None] = "b5e4d3c2b1a9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("ALTER TABLE statement_lines ADD COLUMN note VARCHAR")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("ALTER TABLE statement_lines DROP COLUMN note")
