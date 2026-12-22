"""The check that runs before the server starts."""

import psycopg2
import pytest

from app.core.config import settings
from app.db import check


@pytest.fixture
def unreachable(monkeypatch):
    def refuse(*args, **kwargs):
        raise psycopg2.OperationalError("Network is unreachable")

    monkeypatch.setattr(psycopg2, "connect", refuse)


def test_no_problem_when_the_database_answers():
    assert check.connection_problem(settings.sqlalchemy_url) is None
    check.main()


def test_the_direct_supabase_address_points_to_the_session_pooler(unreachable):
    problem = check.connection_problem("postgresql+psycopg2://postgres:hidden%40pw@db.abcdef.supabase.co:5432/postgres")
    assert "db.abcdef.supabase.co" in problem
    assert "Network is unreachable" in problem
    assert "Session pooler" in problem


@pytest.mark.parametrize("reply", ["FATAL:  Tenant or user not found", "FATAL: (ENOTFOUND) tenant/user a.b not found"])
def test_a_pooler_that_does_not_know_the_project_asks_for_the_exact_address(monkeypatch, reply):
    def refuse(*args, **kwargs):
        raise psycopg2.OperationalError(reply)

    monkeypatch.setattr(psycopg2, "connect", refuse)
    problem = check.connection_problem(
        "postgresql+psycopg2://postgres.abc:pw@aws-0-x.pooler.supabase.com:5432/postgres"
    )
    assert "Copy the exact address" in problem


@pytest.mark.parametrize("host", ["aws-0-x.pooler.supabase.com", "localhost", "db.abc.supabase.co.example.com"])
def test_other_addresses_only_point_to_the_setting(unreachable, host):
    problem = check.connection_problem(f"postgresql+psycopg2://postgres:pw@{host}:5432/postgres")
    assert "DATABASE_URL" in problem
    assert "Session pooler" not in problem


def test_the_password_is_never_shown(unreachable):
    problem = check.connection_problem("postgresql+psycopg2://postgres:hidden%40pw@localhost:5432/postgres")
    assert "hidden" not in problem


def test_the_server_does_not_start_without_a_database(unreachable):
    with pytest.raises(SystemExit) as stopped:
        check.main()
    assert "Could not connect to the database" in str(stopped.value)
