"""What each user did, and what it changed, so it can be undone

Triggers write it down, because they also see rows that a cascade or an UPDATE without the ORM changes. They do
nothing unless the app says who is acting (app/services/activity_recorder.py).

Another table joins with one line in its own migration: SELECT track_activity('the_table')

Only new tables, functions and triggers. No row that is already there changes.

Revision ID: a9c8b7d6e5f4
Revises: e8b7a6f5d4c2
Create Date: 2026-12-23 20:30:00

"""

from typing import Sequence, Union

from alembic import op

revision: str = "a9c8b7d6e5f4"
down_revision: Union[str, Sequence[str], None] = "e8b7a6f5d4c2"
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None

TRACKED = (
    "accounts",
    "categories",
    "account_entries",
    "payee_rules",
    "investments",
    "investment_entries",
    "loans",
    "loan_balances",
    "sips",
    "sip_installments",
    "statement_imports",
    "statement_lines",
    "stock_transactions",
    "transactions",
)


def upgrade() -> None:
    """Upgrade schema."""
    op.execute("""
        CREATE TABLE activities (
            id            SERIAL PRIMARY KEY,
            public_id     VARCHAR(22) NOT NULL UNIQUE
                          DEFAULT translate(encode(uuid_send(gen_random_uuid()), 'base64'), '+/=', '-_'),
            user_id       INTEGER NOT NULL REFERENCES users(id),
            kind          VARCHAR NOT NULL,
            action        VARCHAR NOT NULL,
            undid         INTEGER[],
            undone_by_id  INTEGER REFERENCES activities(id),
            created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT ck_activities_kind CHECK (kind IN ('USER', 'APP', 'UNDO', 'PUT_BACK')),
            CONSTRAINT ck_activities_undid CHECK ((kind IN ('UNDO', 'PUT_BACK')) = (undid IS NOT NULL))
        )
    """)
    op.execute("CREATE INDEX ix_activities_user ON activities (user_id, id)")
    op.execute("""
        CREATE TABLE activity_changes (
            id           BIGSERIAL PRIMARY KEY,
            activity_id  INTEGER NOT NULL REFERENCES activities(id) ON DELETE CASCADE,
            table_name   VARCHAR NOT NULL,
            row_key      VARCHAR NOT NULL,
            op           VARCHAR NOT NULL,
            old          JSONB,
            new          JSONB,
            CONSTRAINT ck_activity_changes_op CHECK (op IN ('INSERT', 'UPDATE', 'DELETE'))
        )
    """)
    op.execute("CREATE INDEX ix_activity_changes_activity ON activity_changes (activity_id, id)")
    op.execute("CREATE INDEX ix_activity_changes_row ON activity_changes (table_name, row_key)")
    for table in ("activities", "activity_changes"):
        op.execute(f"ALTER TABLE {table} ENABLE ROW LEVEL SECURITY")

    # `old` is the whole row as it was. `new` is the whole row if it was added, and otherwise only what changed.
    op.execute("""
        CREATE FUNCTION record_activity() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
        DECLARE
            asked   jsonb := nullif(current_setting('kosh.activity', true), '')::jsonb;
            before  jsonb;
            after   jsonb;
            key     text;
            doing   integer;
        BEGIN
            IF asked IS NULL THEN
                RETURN NULL;
            END IF;
            IF TG_OP <> 'INSERT' THEN
                before := to_jsonb(OLD);
            END IF;
            IF TG_OP <> 'DELETE' THEN
                after := to_jsonb(NEW);
            END IF;
            SELECT string_agg(coalesce(after, before) ->> name, ',' ORDER BY place) INTO key
                FROM unnest(TG_ARGV) WITH ORDINALITY AS part (name, place);
            IF TG_OP = 'UPDATE' THEN
                SELECT jsonb_object_agg(item.key, item.value) INTO after
                    FROM jsonb_each(after) AS item WHERE item.value IS DISTINCT FROM before -> item.key;
                IF after IS NULL THEN
                    RETURN NULL;
                END IF;
            END IF;
            SELECT id INTO doing FROM activities WHERE public_id = asked ->> 'id';
            IF doing IS NULL THEN
                INSERT INTO activities (public_id, user_id, kind, action)
                    VALUES (asked ->> 'id', (asked ->> 'user_id')::integer, asked ->> 'kind', asked ->> 'action')
                    RETURNING id INTO doing;
            END IF;
            INSERT INTO activity_changes (activity_id, table_name, row_key, op, old, new)
                VALUES (doing, TG_TABLE_NAME, key, TG_OP, before, after);
            RETURN NULL;
        END $$
    """)
    op.execute("""
        CREATE FUNCTION track_activity(name text) RETURNS void LANGUAGE plpgsql SET search_path = public AS $$
        DECLARE
            keys text;
        BEGIN
            SELECT string_agg(quote_literal(field.attname), ', ' ORDER BY part.place) INTO keys
                FROM pg_index AS found
                CROSS JOIN LATERAL unnest(found.indkey::int[]) WITH ORDINALITY AS part (number, place)
                JOIN pg_attribute AS field ON field.attrelid = found.indrelid AND field.attnum = part.number
                WHERE found.indrelid = name::regclass AND found.indisprimary;
            EXECUTE format(
                'CREATE TRIGGER record_activity AFTER INSERT OR UPDATE OR DELETE ON %I '
                'FOR EACH ROW EXECUTE FUNCTION record_activity(%s)', name, keys);
        END $$
    """)
    for table in TRACKED:
        op.execute(f"SELECT track_activity('{table}')")


def downgrade() -> None:
    """Downgrade schema."""
    for table in TRACKED:
        op.execute(f"DROP TRIGGER record_activity ON {table}")
    op.execute("DROP FUNCTION track_activity(text)")
    op.execute("DROP FUNCTION record_activity()")
    op.execute("DROP TABLE activity_changes, activities")
