"""What each user keeps from their family

One new table. No row that is already there changes, so everything stays shown until its owner hides it.

Revision ID: c5d6e7f8a9b0
Revises: b3c4d5e6f7a8
Create Date: 2026-12-28 04:30:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "c5d6e7f8a9b0"
down_revision: Union[str, Sequence[str], None] = "b3c4d5e6f7a8"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("""
        CREATE TABLE family_privacy (
            id                    SERIAL PRIMARY KEY,
            user_id               INTEGER NOT NULL REFERENCES users(id),
            level                 VARCHAR NOT NULL,
            scheme_code           INTEGER REFERENCES mutual_funds(scheme_code),
            stock_id              INTEGER REFERENCES stocks(id),
            investment_id         INTEGER REFERENCES investments(id) ON DELETE CASCADE,
            transaction_id        INTEGER REFERENCES transactions(id) ON DELETE CASCADE,
            stock_transaction_id  INTEGER REFERENCES stock_transactions(id) ON DELETE CASCADE,
            entry_id              INTEGER REFERENCES investment_entries(id) ON DELETE CASCADE,
            CONSTRAINT ck_family_privacy_level CHECK (level IN ('HIDDEN', 'LEFT_OUT')),
            CONSTRAINT ck_family_privacy_one_thing CHECK (
                num_nonnulls(scheme_code, stock_id, investment_id, transaction_id, stock_transaction_id, entry_id) = 1
            ),
            CONSTRAINT uq_family_privacy_scheme_code UNIQUE (user_id, scheme_code),
            CONSTRAINT uq_family_privacy_stock_id UNIQUE (user_id, stock_id),
            CONSTRAINT uq_family_privacy_investment_id UNIQUE (investment_id),
            CONSTRAINT uq_family_privacy_transaction_id UNIQUE (transaction_id),
            CONSTRAINT uq_family_privacy_stock_transaction_id UNIQUE (stock_transaction_id),
            CONSTRAINT uq_family_privacy_entry_id UNIQUE (entry_id)
        )
    """)
    op.execute("ALTER TABLE family_privacy ENABLE ROW LEVEL SECURITY")
    op.execute("SELECT track_activity('family_privacy')")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("DROP TABLE family_privacy")
