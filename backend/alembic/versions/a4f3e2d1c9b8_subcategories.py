"""Subcategories

A subcategory is a category with a main category above it. The categories that are already there stay main ones.

Revision ID: a4f3e2d1c9b8
Revises: f3e2d1c9b8a7
Create Date: 2026-12-23 08:30:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "a4f3e2d1c9b8"
down_revision: Union[str, Sequence[str], None] = "f3e2d1c9b8a7"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("ALTER TABLE categories ADD COLUMN parent_id INTEGER REFERENCES categories (id)")
    op.execute("ALTER TABLE categories ADD CONSTRAINT ck_categories_parent CHECK (parent_id <> id)")


def downgrade() -> None:
    """Downgrade schema. The subcategories stay, as main categories."""
    op.execute("ALTER TABLE categories DROP COLUMN parent_id")
