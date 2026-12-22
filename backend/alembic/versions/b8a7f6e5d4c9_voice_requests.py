"""Spoken transactions: the words heard and what was made of them

Revision ID: b8a7f6e5d4c9
Revises: a7f6e5d4c809
Create Date: 2026-12-23 02:00:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "b8a7f6e5d4c9"
down_revision: Union[str, Sequence[str], None] = "a7f6e5d4c809"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("""
        CREATE TABLE voice_requests (
            id          SERIAL PRIMARY KEY,
            user_id     INTEGER NOT NULL REFERENCES users(id),
            button      VARCHAR NOT NULL,
            status      VARCHAR NOT NULL DEFAULT 'STARTED',
            transcript  VARCHAR,
            fields      JSON,
            is_saved    BOOLEAN NOT NULL DEFAULT false,
            created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT ck_voice_requests_button CHECK (button IN ('EXPENSE', 'INCOME', 'TRANSFER')),
            CONSTRAINT ck_voice_requests_status CHECK (status IN ('STARTED', 'FILLED', 'SILENT', 'FAILED'))
        )
    """)
    op.execute("CREATE INDEX ix_voice_requests_user_created ON voice_requests (user_id, created_at)")
    op.execute("ALTER TABLE voice_requests ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("DROP TABLE voice_requests")
