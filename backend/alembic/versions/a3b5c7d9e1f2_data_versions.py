"""A number for each user that rises whenever something of theirs changes

Answers can then be kept for a while: one that was worked out for version 41 is right as long as the user is at 41.
The database counts, so it is also right after the daily job, a script, or another server changed something.

One new table. No row that is already there changes.

Another table with rows of a user joins with one line in its own migration: SELECT count_changes('the_table'), or
SELECT count_changes('the_table', 'its_parent', 'parent_id') when only its parent has a user_id.

Revision ID: a3b5c7d9e1f2
Revises: c5d6e7f8a9b0
Create Date: 2026-12-28 09:30:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "a3b5c7d9e1f2"
down_revision: Union[str, Sequence[str], None] = "c5d6e7f8a9b0"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

# What an everyday expense changes. It leaves `assets_version` as it is, so the investments needn't be read again.
MONEY = (
    "account_entries",
    "activities",
    "categories",
    "family_privacy",
    "goal_links",
    "goals",
    "payee_rules",
    "return_assumptions",
    "statement_imports",
    "statement_lines",
)
OWN = (
    "accounts",
    "account_entries",
    "activities",
    "categories",
    "family_privacy",
    "goals",
    "holdings",
    "investments",
    "loans",
    "payee_rules",
    "recurring_payments",
    "return_assumptions",
    "sips",
    "statement_imports",
    "stock_transactions",
    "transactions",
)
THROUGH_PARENT = (
    ("goal_links", "goals", "goal_id"),
    ("investment_entries", "investments", "investment_id"),
    ("loan_balances", "loans", "loan_id"),
    ("sip_installments", "sips", "sip_id"),
    ("statement_lines", "statement_imports", "import_id"),
)
EVENTS = ("insert", "update", "delete")


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("""
        CREATE TABLE data_versions (
            user_id  INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
            version  BIGINT NOT NULL,
            assets_version  BIGINT NOT NULL
        )
    """)
    op.execute("ALTER TABLE data_versions ENABLE ROW LEVEL SECURITY")
    # Once for each statement, however many rows it changes
    money = ", ".join(f"'{table}'" for table in MONEY)
    op.execute(f"""
        CREATE FUNCTION count_change() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
        DECLARE
            people integer[];
            rise integer := CASE WHEN TG_TABLE_NAME IN ({money}) THEN 0 ELSE 1 END;
        BEGIN
            IF TG_NARGS = 0 THEN
                SELECT array_agg(DISTINCT user_id) INTO people FROM changed;
            ELSE
                EXECUTE format(
                    'SELECT array_agg(DISTINCT parent.user_id) FROM changed JOIN %I AS parent ON parent.id = changed.%I',
                    TG_ARGV[0], TG_ARGV[1]) INTO people;
            END IF;
            INSERT INTO data_versions (user_id, version, assets_version)
                SELECT id, 1, 1 FROM users WHERE id = ANY (people) ORDER BY id
                ON CONFLICT (user_id) DO UPDATE SET version = data_versions.version + 1,
                    assets_version = data_versions.assets_version + rise;
            RETURN NULL;
        END $$
    """)
    op.execute("""
        CREATE FUNCTION count_changes(name text, parent text DEFAULT NULL, link text DEFAULT NULL) RETURNS void
        LANGUAGE plpgsql SET search_path = public AS $$
        DECLARE
            asked text := coalesce(quote_literal(parent) || ', ' || quote_literal(link), '');
        BEGIN
            EXECUTE format('CREATE TRIGGER count_insert AFTER INSERT ON %I REFERENCING NEW TABLE AS changed '
                'FOR EACH STATEMENT EXECUTE FUNCTION count_change(%s)', name, asked);
            EXECUTE format('CREATE TRIGGER count_update AFTER UPDATE ON %I REFERENCING NEW TABLE AS changed '
                'FOR EACH STATEMENT EXECUTE FUNCTION count_change(%s)', name, asked);
            EXECUTE format('CREATE TRIGGER count_delete AFTER DELETE ON %I REFERENCING OLD TABLE AS changed '
                'FOR EACH STATEMENT EXECUTE FUNCTION count_change(%s)', name, asked);
        END $$
    """)
    for table in OWN:
        op.execute(f"SELECT count_changes('{table}')")
    for table, parent, link in THROUGH_PARENT:
        op.execute(f"SELECT count_changes('{table}', '{parent}', '{link}')")


def downgrade() -> None:
    """Downgrade schema."""
    for table in (*OWN, *(table for table, _, _ in THROUGH_PARENT)):
        for event in EVENTS:
            op.execute(f"DROP TRIGGER count_{event} ON {table}")
    op.execute("DROP FUNCTION count_changes(text, text, text)")
    op.execute("DROP FUNCTION count_change()")
    op.execute("DROP TABLE data_versions")
