"""Statements that are imported, and the lines in them

Revision ID: c7d6e5f4a3b2
Revises: a4f3e2d1c9b8
Create Date: 2026-12-23 08:40:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "c7d6e5f4a3b2"
down_revision: Union[str, Sequence[str], None] = "a4f3e2d1c9b8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("ALTER TABLE account_entries DROP CONSTRAINT ck_account_entries_source")
    op.execute(
        "ALTER TABLE account_entries ADD CONSTRAINT ck_account_entries_source "
        "CHECK (source IN ('TYPED', 'VOICE', 'STATEMENT'))"
    )
    op.execute("""
        CREATE TABLE statement_imports (
            id                   SERIAL PRIMARY KEY,
            user_id              INTEGER NOT NULL REFERENCES users(id),
            account_id           INTEGER NOT NULL REFERENCES accounts(id),
            file_name            VARCHAR NOT NULL,
            status               VARCHAR NOT NULL DEFAULT 'REVIEW',
            since                DATE NOT NULL,
            until                DATE NOT NULL,
            opening_balance      NUMERIC(20,2),
            closing_balance      NUMERIC(20,2),
            unread               INTEGER NOT NULL DEFAULT 0,
            breaks               INTEGER NOT NULL DEFAULT 0,
            names_account        BOOLEAN,
            old_opening_balance  NUMERIC(20,2),
            old_opened_on        DATE,
            correction_id        INTEGER REFERENCES account_entries(id) ON DELETE SET NULL,
            saved_at             TIMESTAMPTZ,
            created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT ck_statement_imports_status CHECK (status IN ('REVIEW', 'SAVED'))
        )
    """)
    op.execute("CREATE INDEX ix_statement_imports_user ON statement_imports (user_id)")
    op.execute("CREATE INDEX ix_statement_imports_account ON statement_imports (account_id)")
    op.execute("""
        CREATE TABLE statement_lines (
            id                SERIAL PRIMARY KEY,
            import_id         INTEGER NOT NULL REFERENCES statement_imports(id) ON DELETE CASCADE,
            position          INTEGER NOT NULL,
            line_date         DATE NOT NULL,
            description       VARCHAR NOT NULL,
            amount            NUMERIC(20,2) NOT NULL,
            kind              VARCHAR NOT NULL,
            payee             VARCHAR,
            payee_key         VARCHAR NOT NULL DEFAULT '',
            category_id       INTEGER REFERENCES categories(id),
            other_account_id  INTEGER REFERENCES accounts(id),
            reason            VARCHAR NOT NULL,
            same_as           VARCHAR,
            is_left_out       BOOLEAN NOT NULL DEFAULT false,
            entry_id          INTEGER REFERENCES account_entries(id) ON DELETE SET NULL,
            CONSTRAINT ck_statement_lines_kind CHECK (kind IN ('EXPENSE', 'INCOME', 'TRANSFER')),
            CONSTRAINT ck_statement_lines_amount CHECK (amount <> 0)
        )
    """)
    op.execute("CREATE INDEX ix_statement_lines_import ON statement_lines (import_id, position)")
    op.execute("CREATE INDEX ix_statement_lines_entry ON statement_lines (entry_id)")
    for table in ("statement_imports", "statement_lines"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    """Downgrade schema. The database refuses it while there are imported transactions, so none is lost."""
    op.execute("ALTER TABLE account_entries DROP CONSTRAINT ck_account_entries_source")
    op.execute(
        "ALTER TABLE account_entries ADD CONSTRAINT ck_account_entries_source CHECK (source IN ('TYPED', 'VOICE'))"
    )
    op.execute("DROP TABLE statement_lines")
    op.execute("DROP TABLE statement_imports")
