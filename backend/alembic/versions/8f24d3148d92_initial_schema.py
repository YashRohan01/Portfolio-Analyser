"""Initial Schema

Revision ID: 8f24d3148d92
Revises:
Create Date: 2026-12-10 09:39:45.867521

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = '8f24d3148d92'
down_revision: Union[str, Sequence[str], None] = None
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("""
        CREATE TABLE users (
            id              SERIAL PRIMARY KEY,
            email           VARCHAR NOT NULL UNIQUE,
            password_hash   VARCHAR NOT NULL,
            first_name      VARCHAR,
            last_name       VARCHAR,
            created_at      TIMESTAMPTZ DEFAULT now(),
            modified_at     TIMESTAMPTZ DEFAULT now(),
            is_active       BOOLEAN DEFAULT TRUE
        )
    """)

    op.execute("""
        CREATE TABLE mutual_funds (
            scheme_code     INTEGER PRIMARY KEY,
            scheme_name     VARCHAR,
            fund_house      VARCHAR,
            category        VARCHAR,
            latest_nav      DOUBLE PRECISION,
            latest_nav_date TIMESTAMP
        )
    """)

    op.execute("""
        CREATE TABLE holdings (
            id              SERIAL PRIMARY KEY,
            user_id         INTEGER NOT NULL REFERENCES users(id),
            scheme_code     INTEGER NOT NULL REFERENCES mutual_funds(scheme_code),
            total_units     DOUBLE PRECISION,
            invested_amount DOUBLE PRECISION,
            avg_nav         DOUBLE PRECISION,
            updated_at      TIMESTAMP
        )
    """)

    op.execute("""
        CREATE TABLE sips (
            id              SERIAL PRIMARY KEY,
            user_id         INTEGER NOT NULL REFERENCES users(id),
            scheme_code     INTEGER NOT NULL REFERENCES mutual_funds(scheme_code),
            amount          DOUBLE PRECISION,
            frequency       VARCHAR,
            sip_day         INTEGER,
            start_date      TIMESTAMP,
            end_date        TIMESTAMP,
            status          VARCHAR
        )
    """)

    op.execute("""
        CREATE TABLE transactions (
            id              SERIAL PRIMARY KEY,
            user_id         INTEGER NOT NULL REFERENCES users(id),
            scheme_code     INTEGER NOT NULL REFERENCES mutual_funds(scheme_code),
            sip_id          INTEGER REFERENCES sips(id),
            txn_type        VARCHAR,
            txn_date        TIMESTAMP,
            amount          DOUBLE PRECISION,
            nav             DOUBLE PRECISION,
            units           DOUBLE PRECISION
        )
    """)


def downgrade() -> None:
    """Downgrade schema."""
    # Drop in reverse dependency order
    op.execute("DROP TABLE IF EXISTS transactions")
    op.execute("DROP TABLE IF EXISTS sips")
    op.execute("DROP TABLE IF EXISTS holdings")
    op.execute("DROP TABLE IF EXISTS mutual_funds")
    op.execute("DROP TABLE IF EXISTS users")