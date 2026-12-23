"""Payments that leave an account again and again

A new table, and a link from what it paid back to it. No row that is already there changes.

Revision ID: a2b3c4d5e6f7
Revises: a9c8b7d6e5f4
Create Date: 2026-12-23 20:30:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "a2b3c4d5e6f7"
down_revision: Union[str, Sequence[str], None] = "a9c8b7d6e5f4"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

SOURCES = "ALTER TABLE account_entries ADD CONSTRAINT ck_account_entries_source CHECK (source IN ({}))"


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("""
        CREATE TABLE recurring_payments (
            id              SERIAL PRIMARY KEY,
            public_id       VARCHAR(22) NOT NULL UNIQUE
                            DEFAULT translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/=', '-_'),
            user_id         INTEGER NOT NULL REFERENCES users(id),
            account_id      INTEGER NOT NULL REFERENCES accounts(id),
            name            VARCHAR NOT NULL,
            amount          NUMERIC(20, 2) NOT NULL,
            category_id     INTEGER REFERENCES categories(id),
            note            VARCHAR,
            investment_id   INTEGER REFERENCES investments(id) ON DELETE CASCADE,
            loan_id         INTEGER REFERENCES loans(id) ON DELETE SET NULL,
            interval_count  INTEGER NOT NULL,
            interval_unit   VARCHAR NOT NULL,
            repeat_on       VARCHAR NOT NULL,
            start_date      DATE NOT NULL,
            end_date        DATE,
            next_index      INTEGER NOT NULL DEFAULT 0,
            is_paused       BOOLEAN NOT NULL DEFAULT false,
            created_at      TIMESTAMPTZ DEFAULT now(),
            CONSTRAINT ck_recurring_payments_amount CHECK (amount > 0),
            CONSTRAINT ck_recurring_payments_repeat_on
                CHECK (repeat_on IN ('SAME_DAY', 'SAME_WEEKDAY', 'LAST_WEEKDAY')),
            CONSTRAINT ck_recurring_payments_one_link CHECK (num_nonnulls(investment_id, loan_id) <= 1)
        )
    """)
    op.execute("CREATE INDEX ix_recurring_payments_user_id ON recurring_payments (user_id)")
    op.execute("ALTER TABLE recurring_payments ENABLE ROW LEVEL SECURITY")
    op.execute("SELECT track_activity('recurring_payments')")
    for table in ("account_entries", "investment_entries"):
        op.execute(
            f"ALTER TABLE {table} ADD COLUMN recurring_id INTEGER REFERENCES recurring_payments(id) ON DELETE SET NULL"
        )
        op.execute(f"CREATE INDEX ix_{table}_recurring_id ON {table} (recurring_id)")
    op.execute("ALTER TABLE account_entries DROP CONSTRAINT ck_account_entries_source")
    op.execute(SOURCES.format("'TYPED', 'VOICE', 'STATEMENT', 'RECURRING'"))


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("UPDATE account_entries SET source = 'TYPED' WHERE source = 'RECURRING'")
    op.execute("ALTER TABLE account_entries DROP CONSTRAINT ck_account_entries_source")
    op.execute(SOURCES.format("'TYPED', 'VOICE', 'STATEMENT'"))
    for table in ("account_entries", "investment_entries"):
        op.execute(f"ALTER TABLE {table} DROP COLUMN recurring_id")
    op.execute("DROP TABLE recurring_payments")
