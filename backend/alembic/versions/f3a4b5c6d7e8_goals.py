"""Goals, what counts for them, and the returns a user expects

Three new tables. No row that is already there changes.

Revision ID: f3a4b5c6d7e8
Revises: c4d5e6f7a8b9
Create Date: 2026-12-27 20:00:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "f3a4b5c6d7e8"
down_revision: Union[str, Sequence[str], None] = "c4d5e6f7a8b9"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TABLES = ("goals", "goal_links", "return_assumptions")
PUBLIC_ID = "VARCHAR(22) NOT NULL UNIQUE DEFAULT translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/=', '-_')"


def upgrade() -> None:
    """Upgrade schema."""
    op.execute(f"""
        CREATE TABLE goals (
            id             SERIAL PRIMARY KEY,
            public_id      {PUBLIC_ID},
            user_id        INTEGER NOT NULL REFERENCES users(id),
            kind           VARCHAR NOT NULL,
            name           VARCHAR NOT NULL,
            target_amount  NUMERIC(20, 2) NOT NULL,
            priced_on      DATE NOT NULL,
            target_date    DATE NOT NULL,
            inflation      NUMERIC(7, 4) NOT NULL,
            monthly        NUMERIC(20, 2) NOT NULL DEFAULT 0,
            monthly_in     VARCHAR NOT NULL DEFAULT 'DEBT',
            priority       INTEGER NOT NULL,
            done_on        DATE,
            created_at     TIMESTAMPTZ DEFAULT now(),
            CONSTRAINT ck_goals_target CHECK (target_amount > 0),
            CONSTRAINT ck_goals_monthly CHECK (monthly >= 0),
            CONSTRAINT ck_goals_monthly_in CHECK (monthly_in IN ('SHARES', 'DEBT', 'GOLD', 'CASH', 'OTHER'))
        )
    """)
    op.execute("CREATE INDEX ix_goals_user_id ON goals (user_id)")
    op.execute(f"""
        CREATE TABLE goal_links (
            id              SERIAL PRIMARY KEY,
            public_id       {PUBLIC_ID},
            goal_id         INTEGER NOT NULL REFERENCES goals(id) ON DELETE CASCADE,
            scheme_code     INTEGER REFERENCES mutual_funds(scheme_code),
            stock_id        INTEGER REFERENCES stocks(id),
            investment_id   INTEGER REFERENCES investments(id) ON DELETE CASCADE,
            account_id      INTEGER REFERENCES accounts(id) ON DELETE CASCADE,
            share           NUMERIC(7, 4),
            amount          NUMERIC(20, 2),
            counts_regular  BOOLEAN NOT NULL DEFAULT true,
            sold_seen       NUMERIC(20, 2) NOT NULL DEFAULT 0,
            CONSTRAINT ck_goal_links_one_thing
                CHECK (num_nonnulls(scheme_code, stock_id, investment_id, account_id) = 1),
            CONSTRAINT ck_goal_links_amount CHECK ((account_id IS NULL) = (amount IS NULL)),
            CONSTRAINT ck_goal_links_share CHECK ((account_id IS NULL) = (share IS NOT NULL)),
            CONSTRAINT ck_goal_links_amount_positive CHECK (amount > 0),
            CONSTRAINT ck_goal_links_share_range CHECK (share > 0 AND share <= 100)
        )
    """)
    for column in ("goal_id", "investment_id", "account_id"):
        op.execute(f"CREATE INDEX ix_goal_links_{column} ON goal_links ({column})")
    op.execute("""
        CREATE TABLE return_assumptions (
            user_id  INTEGER PRIMARY KEY REFERENCES users(id),
            shares   NUMERIC(7, 4) NOT NULL,
            debt     NUMERIC(7, 4) NOT NULL,
            gold     NUMERIC(7, 4) NOT NULL,
            cash     NUMERIC(7, 4) NOT NULL,
            other    NUMERIC(7, 4) NOT NULL
        )
    """)
    for table in TABLES:
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")
        op.execute(f"SELECT track_activity('{table}')")


def downgrade() -> None:
    """Downgrade schema."""
    op.execute("DROP TABLE return_assumptions, goal_links, goals")
