"""What one person in the family sees can differ from what everybody sees

A choice without a viewer is for everybody, as all of them are until now. No row that is already there changes.

Revision ID: b4c6d8e0f2a3
Revises: a3b5c7d9e1f2
Create Date: 2026-12-28 15:00:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "b4c6d8e0f2a3"
down_revision: Union[str, Sequence[str], None] = "a3b5c7d9e1f2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# What a choice is about, and what names it: a fund or stock is shared by many users, the others have one owner
THINGS = {
    "scheme_code": "user_id, scheme_code",
    "stock_id": "user_id, stock_id",
    "investment_id": "investment_id",
    "transaction_id": "transaction_id",
    "stock_transaction_id": "stock_transaction_id",
    "entry_id": "entry_id",
}


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("ALTER TABLE family_privacy ADD COLUMN viewer_id INTEGER REFERENCES users(id)")
    op.execute("ALTER TABLE family_privacy DROP CONSTRAINT ck_family_privacy_level")
    op.execute("""
        ALTER TABLE family_privacy ADD CONSTRAINT ck_family_privacy_level CHECK (
            level IN ('HIDDEN', 'LEFT_OUT') OR (level = 'SHOWN' AND viewer_id IS NOT NULL)
        )
    """)
    op.execute("ALTER TABLE family_privacy ADD CONSTRAINT ck_family_privacy_viewer CHECK (viewer_id <> user_id)")
    for column, names in THINGS.items():
        op.execute(f"ALTER TABLE family_privacy DROP CONSTRAINT uq_family_privacy_{column}")
        op.execute(
            f"CREATE UNIQUE INDEX uq_family_privacy_{column} ON family_privacy ({names}, coalesce(viewer_id, 0)) "
            f"WHERE {column} IS NOT NULL"
        )


def downgrade() -> None:
    """Downgrade schema. What was chosen for one person is lost."""
    op.execute("DELETE FROM family_privacy WHERE viewer_id IS NOT NULL")
    for column, names in THINGS.items():
        op.execute(f"DROP INDEX uq_family_privacy_{column}")
        op.execute(f"ALTER TABLE family_privacy ADD CONSTRAINT uq_family_privacy_{column} UNIQUE ({names})")
    op.execute("ALTER TABLE family_privacy DROP CONSTRAINT ck_family_privacy_viewer")
    op.execute("ALTER TABLE family_privacy DROP CONSTRAINT ck_family_privacy_level")
    op.execute(
        "ALTER TABLE family_privacy ADD CONSTRAINT ck_family_privacy_level CHECK (level IN ('HIDDEN', 'LEFT_OUT'))"
    )
    op.execute("ALTER TABLE family_privacy DROP COLUMN viewer_id")
