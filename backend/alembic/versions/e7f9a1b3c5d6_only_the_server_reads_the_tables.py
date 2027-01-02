"""Only the server reads the tables

Supabase gives its two public roles, `anon` and `authenticated`, every right on every table, and counts on row level
security to let nothing through. Kosh never uses them: its server logs in to the database itself. So they get no rights
at all, which keeps the tables closed even if row level security were ever off for one.

Changes no row. Where these roles don't exist, as on a plain Postgres, it does nothing.

Revision ID: e7f9a1b3c5d6
Revises: d6e8f0a2b4c5
Create Date: 2027-01-02 13:00:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "e7f9a1b3c5d6"
down_revision: Union[str, Sequence[str], None] = "d6e8f0a2b4c5"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

FOR_EACH_ROLE = """
    DO $$
    DECLARE visitor text;
    BEGIN
        FOR visitor IN SELECT rolname FROM pg_roles WHERE rolname IN ('anon', 'authenticated') LOOP
            {orders}
        END LOOP;
    END $$
"""


def _for_each_role(*orders: str) -> None:
    lines = "\n            ".join(f"EXECUTE format('{order}', visitor);" for order in orders)
    op.execute(FOR_EACH_ROLE.format(orders=lines))


def upgrade() -> None:
    """Upgrade schema."""
    _for_each_role(
        "REVOKE ALL ON ALL TABLES IN SCHEMA public FROM %I",
        "REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM %I",
        "REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM %I",
        # And on what later migrations add
        "ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM %I",
        "ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM %I",
        "ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM %I",
    )
    # Functions are open to everybody by default. Triggers run without this right, and the owner keeps it.
    op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT FROM pg_roles WHERE rolname = 'anon') THEN
                REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
            END IF;
        END $$
    """)


def downgrade() -> None:
    """Downgrade schema."""
    _for_each_role(
        "GRANT ALL ON ALL TABLES IN SCHEMA public TO %I",
        "GRANT ALL ON ALL SEQUENCES IN SCHEMA public TO %I",
        "GRANT ALL ON ALL FUNCTIONS IN SCHEMA public TO %I",
        "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO %I",
        "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON SEQUENCES TO %I",
        "ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON FUNCTIONS TO %I",
    )
