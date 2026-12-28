"""Statements that overlap

A line that another saved statement of the account has too points at that line, and is counted only there.

Revision ID: c5d7e9f1a3b4
Revises: b4c6d8e0f2a3
Create Date: 2026-12-28 18:30:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "c5d7e9f1a3b4"
down_revision: Union[str, Sequence[str], None] = "b4c6d8e0f2a3"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute(
        "ALTER TABLE statement_lines ADD COLUMN repeats_id INTEGER REFERENCES statement_lines (id) ON DELETE SET NULL"
    )
    op.execute("CREATE INDEX ix_statement_lines_repeats ON statement_lines (repeats_id)")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("ALTER TABLE statement_lines DROP COLUMN repeats_id")
