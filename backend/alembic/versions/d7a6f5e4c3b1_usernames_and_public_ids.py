"""Usernames, and a random public id for every row that the browser gets to see

Adding the column fills it for the rows that are already there. No row is changed otherwise or removed.

Revision ID: d7a6f5e4c3b1
Revises: c6f5e4d3b2a0
Create Date: 2026-12-23 11:30:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "d7a6f5e4c3b1"
down_revision: Union[str, Sequence[str], None] = "c6f5e4d3b2a0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = (
    "users",
    "accounts",
    "categories",
    "account_entries",
    "payee_rules",
    "sips",
    "sip_installments",
    "transactions",
    "stock_transactions",
    "investments",
    "investment_entries",
    "loans",
    "statement_imports",
    "statement_lines",
    "voice_requests",
)

NEW_PUBLIC_ID = "translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/=', '-_')"


def upgrade() -> None:
    """Upgrade schema."""
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ADD COLUMN public_id VARCHAR(22) NOT NULL DEFAULT {NEW_PUBLIC_ID}")
        op.execute(f"ALTER TABLE {table} ADD CONSTRAINT {table}_public_id_key UNIQUE (public_id)")
    op.execute("ALTER TABLE users ADD COLUMN username VARCHAR(30)")
    op.execute("ALTER TABLE users ADD CONSTRAINT users_username_key UNIQUE (username)")
    op.execute("ALTER TABLE users ADD CONSTRAINT ck_users_username CHECK (username ~ '^[a-z][a-z0-9_-]{2,29}$')")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("ALTER TABLE users DROP COLUMN username")
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} DROP COLUMN public_id")
