"""Families, their members and the invites to join them

Only new tables. Nothing that is already there changes.

Revision ID: e8b7a6f5d4c2
Revises: d7a6f5e4c3b1
Create Date: 2026-12-23 11:50:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "e8b7a6f5d4c2"
down_revision: Union[str, Sequence[str], None] = "d7a6f5e4c3b1"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

PUBLIC_ID = (
    "public_id VARCHAR(22) NOT NULL UNIQUE "
    "DEFAULT translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/=', '-_')"
)


def upgrade() -> None:
    """Upgrade schema."""
    op.execute(f"""
        CREATE TABLE families (
            id          SERIAL PRIMARY KEY,
            {PUBLIC_ID},
            name        VARCHAR(60) NOT NULL,
            created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
        )
    """)
    op.execute(f"""
        CREATE TABLE family_members (
            id         SERIAL PRIMARY KEY,
            {PUBLIC_ID},
            family_id  INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE,
            user_id    INTEGER NOT NULL UNIQUE REFERENCES users(id),
            role       VARCHAR NOT NULL,
            joined_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT ck_family_members_role CHECK (role IN ('OWNER', 'MEMBER'))
        )
    """)
    op.execute("CREATE INDEX ix_family_members_family ON family_members (family_id)")
    op.execute(f"""
        CREATE TABLE family_invites (
            id               SERIAL PRIMARY KEY,
            {PUBLIC_ID},
            family_id        INTEGER NOT NULL REFERENCES families(id) ON DELETE CASCADE,
            invited_user_id  INTEGER NOT NULL REFERENCES users(id),
            invited_by       INTEGER NOT NULL REFERENCES users(id),
            invited_as       VARCHAR NOT NULL,
            token_hash       VARCHAR(64) NOT NULL UNIQUE,
            status           VARCHAR NOT NULL DEFAULT 'PENDING',
            created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
            expires_at       TIMESTAMPTZ NOT NULL,
            emailed_at       TIMESTAMPTZ,
            answered_at      TIMESTAMPTZ,
            CONSTRAINT ck_family_invites_status CHECK (status IN ('PENDING', 'ACCEPTED', 'DECLINED', 'CANCELLED'))
        )
    """)
    op.execute("CREATE INDEX ix_family_invites_invited_user ON family_invites (invited_user_id)")
    op.execute(
        "CREATE UNIQUE INDEX uq_family_invites_pending ON family_invites (family_id, invited_user_id) "
        "WHERE status = 'PENDING'"
    )
    for table in ("families", "family_members", "family_invites"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    """Downgrade schema."""
    for table in ("family_invites", "family_members", "families"):
        op.execute(f"DROP TABLE {table}")
