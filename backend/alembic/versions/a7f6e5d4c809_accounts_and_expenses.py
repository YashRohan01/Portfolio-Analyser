"""Accounts, what goes in and out of them, categories and remembered payees

Revision ID: a7f6e5d4c809
Revises: f6e5d4c3b708
Create Date: 2026-12-23 00:30:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "a7f6e5d4c809"
down_revision: Union[str, Sequence[str], None] = "f6e5d4c3b708"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("""
        CREATE TABLE accounts (
            id               SERIAL PRIMARY KEY,
            user_id          INTEGER NOT NULL REFERENCES users(id),
            type             VARCHAR NOT NULL,
            name             VARCHAR NOT NULL,
            bank             VARCHAR,
            last4            VARCHAR(4),
            upi_ids          JSON NOT NULL DEFAULT '[]',
            opening_balance  NUMERIC(20,2) NOT NULL,
            opened_on        DATE NOT NULL,
            low_balance      NUMERIC(20,2),
            credit_limit     NUMERIC(20,2),
            statement_day    INTEGER,
            due_day          INTEGER,
            closed_on        DATE,
            created_at       TIMESTAMPTZ DEFAULT now(),
            CONSTRAINT ck_accounts_type
                CHECK (type IN ('SAVINGS', 'SALARY', 'CURRENT', 'CREDIT_CARD', 'WALLET', 'CASH')),
            CONSTRAINT ck_accounts_days CHECK (statement_day BETWEEN 1 AND 31 AND due_day BETWEEN 1 AND 31),
            CONSTRAINT ck_accounts_limit CHECK (credit_limit > 0)
        )
    """)
    op.execute("CREATE INDEX ix_accounts_user_id ON accounts (user_id)")
    op.execute("""
        CREATE TABLE categories (
            id          SERIAL PRIMARY KEY,
            user_id     INTEGER NOT NULL REFERENCES users(id),
            key         VARCHAR,
            kind        VARCHAR NOT NULL,
            name        VARCHAR NOT NULL,
            is_hidden   BOOLEAN NOT NULL DEFAULT false,
            CONSTRAINT uq_categories_key UNIQUE (user_id, key),
            CONSTRAINT ck_categories_kind CHECK (kind IN ('EXPENSE', 'INCOME'))
        )
    """)
    op.execute("""
        CREATE TABLE account_entries (
            id             SERIAL PRIMARY KEY,
            user_id        INTEGER NOT NULL REFERENCES users(id),
            account_id     INTEGER NOT NULL REFERENCES accounts(id),
            to_account_id  INTEGER REFERENCES accounts(id),
            kind           VARCHAR NOT NULL,
            entry_date     DATE NOT NULL,
            amount         NUMERIC(20,2) NOT NULL,
            payee          VARCHAR,
            payee_key      VARCHAR,
            category_id    INTEGER REFERENCES categories(id),
            note           VARCHAR,
            source         VARCHAR NOT NULL DEFAULT 'TYPED',
            created_at     TIMESTAMPTZ DEFAULT now(),
            CONSTRAINT ck_account_entries_kind CHECK (kind IN ('EXPENSE', 'INCOME', 'TRANSFER', 'CORRECTION')),
            CONSTRAINT ck_account_entries_source CHECK (source IN ('TYPED', 'VOICE')),
            CONSTRAINT ck_account_entries_amount CHECK (amount > 0 OR (kind = 'CORRECTION' AND amount <> 0)),
            CONSTRAINT ck_account_entries_transfer
                CHECK ((kind = 'TRANSFER') = (to_account_id IS NOT NULL) AND to_account_id <> account_id)
        )
    """)
    op.execute("CREATE INDEX ix_account_entries_user_date ON account_entries (user_id, entry_date)")
    op.execute("CREATE INDEX ix_account_entries_account_id ON account_entries (account_id)")
    op.execute("CREATE INDEX ix_account_entries_to_account_id ON account_entries (to_account_id)")
    op.execute("CREATE INDEX ix_account_entries_payee ON account_entries (user_id, payee_key)")
    op.execute("""
        CREATE TABLE payee_rules (
            id           SERIAL PRIMARY KEY,
            user_id      INTEGER NOT NULL REFERENCES users(id),
            kind         VARCHAR NOT NULL,
            match        VARCHAR NOT NULL,
            pattern      VARCHAR NOT NULL,
            label        VARCHAR NOT NULL,
            category_id  INTEGER REFERENCES categories(id),
            created_at   TIMESTAMPTZ DEFAULT now(),
            CONSTRAINT uq_payee_rules_pattern UNIQUE (user_id, kind, match, pattern),
            CONSTRAINT ck_payee_rules_kind CHECK (kind IN ('EXPENSE', 'INCOME')),
            CONSTRAINT ck_payee_rules_match CHECK (match IN ('PAYEE', 'KEYWORD')),
            CONSTRAINT ck_payee_rules_ask CHECK (match = 'PAYEE' OR category_id IS NOT NULL)
        )
    """)
    for table in ("accounts", "categories", "account_entries", "payee_rules"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("DROP TABLE payee_rules")
    op.execute("DROP TABLE account_entries")
    op.execute("DROP TABLE categories")
    op.execute("DROP TABLE accounts")
