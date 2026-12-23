"""Remember which refresh token each one was swapped for

One new, empty column. Nothing that is already there changes, and everybody stays logged in.

Revision ID: f1a2b3c4d5e6
Revises: e8b7a6f5d4c2
Create Date: 2026-12-23 18:10:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "f1a2b3c4d5e6"
down_revision: Union[str, Sequence[str], None] = "e8b7a6f5d4c2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("ALTER TABLE refresh_tokens ADD COLUMN parent_id INTEGER REFERENCES refresh_tokens(id)")
    op.execute("CREATE INDEX ix_refresh_tokens_parent_id ON refresh_tokens (parent_id)")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("ALTER TABLE refresh_tokens DROP COLUMN parent_id")
