"""The time of a transaction, cards shown by the credit that is left, and speech without a button for each type

Only adds to what is there. Transactions saved before this have no time.

Revision ID: c4d5e6f7a8b9
Revises: a2b3c4d5e6f7
Create Date: 2026-12-23 20:30:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "c4d5e6f7a8b9"
down_revision: Union[str, Sequence[str], None] = "a2b3c4d5e6f7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("ALTER TABLE account_entries ADD COLUMN entry_time TIME")
    op.execute("""
        ALTER TABLE accounts
            ADD COLUMN card_shows VARCHAR NOT NULL DEFAULT 'OWED',
            ADD CONSTRAINT ck_accounts_card_shows
                CHECK (card_shows = 'OWED' OR (card_shows = 'LEFT' AND credit_limit IS NOT NULL))
    """)
    op.execute("ALTER TABLE voice_requests ALTER COLUMN button DROP NOT NULL")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("UPDATE voice_requests SET button = 'EXPENSE' WHERE button IS NULL")
    op.execute("ALTER TABLE voice_requests ALTER COLUMN button SET NOT NULL")
    op.execute("ALTER TABLE accounts DROP COLUMN card_shows")
    op.execute("ALTER TABLE account_entries DROP COLUMN entry_time")
