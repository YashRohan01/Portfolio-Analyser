"""The migration has to keep every row that is already in the Supabase database."""

import pytest
from alembic.config import Config
from sqlalchemy import text

from alembic import command
from app.db.session import engine
from tests.conftest import BACKEND

CONFIG = Config(str(BACKEND / "alembic.ini"))


@pytest.fixture
def old_database():
    """A database as it was before this work, restored to the newest version afterwards."""

    def rebuild(revision):
        with engine.begin() as connection:
            connection.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public"))
        command.upgrade(CONFIG, revision)

    rebuild("8f24d3148d92")
    yield
    rebuild("head")


def test_existing_rows_survive_the_upgrade(old_database):
    with engine.begin() as connection:
        connection.execute(
            text("""
            INSERT INTO users (email, password_hash, first_name) VALUES ('test@example.com', 'hash', 'Test');
            INSERT INTO mutual_funds VALUES
                (1, 'Fund A', 'House', 'Category', 788.0248, '2026-12-15'),
                (2, 'Closed fund', NULL, NULL, NULL, NULL);
            INSERT INTO sips (user_id, scheme_code, amount, start_date) VALUES (1, 1, 1000.5, '2026-01-05');
            INSERT INTO holdings (user_id, scheme_code, total_units) VALUES (1, 1, 1.234567);
            INSERT INTO transactions (user_id, scheme_code, txn_type, txn_date, amount, nav, units)
                VALUES (1, 1, 'BUY', '2026-01-05', 1000.5, 788.0248, 1.269630);
        """)
        )
    command.upgrade(CONFIG, "head")
    with engine.connect() as connection:
        funds = connection.execute(text("SELECT latest_nav::text, latest_nav_date::text FROM mutual_funds ORDER BY 1"))
        assert funds.all() == [("788.024800", "2026-12-15"), (None, None)]
        assert connection.scalar(text("SELECT password_hash FROM users")) == "hash"
        assert connection.scalar(text("SELECT amount::text FROM sips")) == "1000.50"
        assert connection.scalar(text("SELECT total_units::text FROM holdings")) == "1.234567"
        assert connection.scalar(text("SELECT units::text FROM transactions")) == "1.269630"


def test_gap_corrections_move_to_the_next_transaction(old_database):
    """What an earlier version of the import put before the account's old start, on 30 November here."""
    command.upgrade(CONFIG, "c7d6e5f4a3b2")
    with engine.begin() as connection:
        connection.execute(
            text("""
            INSERT INTO users (email, password_hash, first_name) VALUES ('test@example.com', 'hash', 'Test');
            INSERT INTO accounts (user_id, type, name, opening_balance, opened_on, upi_ids)
                VALUES (1, 'SAVINGS', 'Bank', 1000, '2023-11-01', '{}');
            INSERT INTO account_entries (user_id, account_id, kind, entry_date, amount, source) VALUES
                (1, 1, 'EXPENSE', '2023-11-30', 300, 'STATEMENT'),
                (1, 1, 'CORRECTION', '2023-11-30', 8300, 'STATEMENT'),
                (1, 1, 'EXPENSE', '2023-12-12', 100, 'TYPED');
            INSERT INTO statement_imports
                (user_id, account_id, file_name, status, since, until,
                 old_opened_on, old_opening_balance, correction_id)
                VALUES (1, 1, 'nov.pdf', 'SAVED', '2023-11-01', '2023-11-30', '2023-12-01', 9000, 2);
        """)
        )
    days = text("SELECT entry_date::text, amount::text FROM account_entries ORDER BY id")
    command.upgrade(CONFIG, "head")
    with engine.connect() as connection:
        assert connection.execute(days).all() == [
            ("2023-11-30", "300.00"),
            ("2023-12-12", "8300.00"),
            ("2023-12-12", "100.00"),
        ]


def test_models_and_migrations_agree():
    command.check(CONFIG)


def test_old_rows_get_a_public_id_and_nothing_else_changes(old_database):
    command.upgrade(CONFIG, "c6f5e4d3b2a0")
    with engine.begin() as connection:
        connection.execute(
            text("""
            INSERT INTO users (email, password_hash, first_name) VALUES ('test@example.com', 'hash', 'Test');
            INSERT INTO accounts (user_id, type, name, opening_balance, opened_on, upi_ids)
                SELECT 1, 'SAVINGS', 'Bank ' || number, number, '2023-11-01', '[]' FROM generate_series(1, 300) number;
        """)
        )
        before = connection.execute(text("SELECT id, name, opening_balance, color FROM accounts ORDER BY id")).all()
    command.upgrade(CONFIG, "head")
    with engine.connect() as connection:
        after = connection.execute(text("SELECT id, name, opening_balance, color FROM accounts ORDER BY id")).all()
        ids = connection.scalars(text("SELECT public_id FROM accounts")).all()
        assert after == before
        assert len(set(ids)) == 300
        assert all(len(item) == 22 and item.replace("-", "").replace("_", "").isalnum() for item in ids)
        assert connection.scalar(text("SELECT username FROM users")) is None


def test_the_public_roles_of_supabase_get_no_rights(old_database):
    """Supabase gives them every right on every table, also on those that come later."""
    roles = "anon, authenticated"
    with engine.begin() as connection:
        known = connection.scalars(text("SELECT rolname FROM pg_roles")).all()
        for role in {"anon", "authenticated"} - set(known):
            connection.execute(text("CREATE ROLE " + role))
        connection.execute(text(f"GRANT USAGE ON SCHEMA public TO {roles}"))
        for kind in ("TABLES", "SEQUENCES", "FUNCTIONS"):
            connection.execute(text(f"ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON {kind} TO {roles}"))
    try:
        command.upgrade(CONFIG, "d6e8f0a2b4c5")
        may_read = text("SELECT has_table_privilege('anon', 'activities', 'SELECT')")
        with engine.connect() as connection:
            assert connection.scalar(may_read)
        command.upgrade(CONFIG, "head")
        with engine.begin() as connection:
            connection.execute(text("CREATE TABLE made_later (id serial PRIMARY KEY)"))
            left = connection.scalars(
                text("""
                SELECT relname FROM pg_class, unnest(ARRAY['anon', 'authenticated']) AS role
                    WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r', 'S')
                      AND CASE relkind WHEN 'S' THEN has_sequence_privilege(role, oid, 'USAGE, SELECT, UPDATE')
                          ELSE has_table_privilege(role, oid, 'SELECT, INSERT, UPDATE, DELETE, TRUNCATE') END
                UNION ALL
                SELECT proname FROM pg_proc, unnest(ARRAY['anon', 'authenticated']) AS role
                    WHERE pronamespace = 'public'::regnamespace AND has_function_privilege(role, oid, 'EXECUTE')
            """)
            ).all()
            assert left == []
            # The server itself still can, and its triggers still run
            connection.execute(text("INSERT INTO users (email, first_name) VALUES ('test@example.com', 'Test')"))
            connection.execute(
                text("""
                INSERT INTO accounts (user_id, type, name, opening_balance, upi_ids)
                    VALUES (1, 'SAVINGS', 'Bank', 0, '{}')
            """)
            )
            assert connection.scalar(text("SELECT count(*) FROM data_versions")) == 1
    finally:
        with engine.begin() as connection:
            connection.execute(text(f"DROP OWNED BY {roles}"))
            for role in {"anon", "authenticated"} - set(known):
                connection.execute(text("DROP ROLE " + role))
