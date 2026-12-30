"""Accounts that need no starting amount, such as a new card that only has a name

Changes no row that is there.

Revision ID: d6e8f0a2b4c5
Revises: c5d7e9f1a3b4
Create Date: 2026-12-30 20:00:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "d6e8f0a2b4c5"
down_revision: Union[str, Sequence[str], None] = "c5d7e9f1a3b4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("ALTER TABLE accounts ALTER COLUMN opened_on DROP NOT NULL")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("""
        UPDATE accounts SET opened_on = LEAST(
            accounts.created_at::date,
            (SELECT min(entry_date) FROM account_entries WHERE accounts.id IN (account_id, to_account_id))
        ) WHERE opened_on IS NULL
    """)
    op.execute("ALTER TABLE accounts ALTER COLUMN opened_on SET NOT NULL")
