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


def test_models_and_migrations_agree():
    command.check(CONFIG)
