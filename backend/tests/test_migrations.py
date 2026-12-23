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
