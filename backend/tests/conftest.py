"""Test setup. Tests run on their own Postgres database and never touch the network."""

import os
from datetime import date
from pathlib import Path

from sqlalchemy.engine import make_url

TEST_DATABASE_URL = os.environ.get("TEST_DATABASE_URL", "postgresql://postgres@localhost:5432/portfolio_test")

# Tests empty every table, so refuse any database that isn't clearly a test database.
if not (make_url(TEST_DATABASE_URL).database or "").endswith("_test"):
    raise RuntimeError("TEST_DATABASE_URL must name a database that ends in _test")

os.environ.update(
    DATABASE_URL=TEST_DATABASE_URL,
    JWT_SECRET="test-secret-that-is-long-enough-for-hs256",
    ADMIN_TOKEN="test-admin-token",
    ENVIRONMENT="dev",
    GOOGLE_CLIENT_ID="test-client-id",
    GOOGLE_CLIENT_SECRET="test-client-secret",
    FRONTEND_URL="http://frontend.test",
    COOKIE_SAMESITE="lax",
    NVIDIA_API_KEY="test-nvidia-key",
    GROQ_API_KEY="",
    GEMINI_API_KEY="",
    SMTP_HOST="",
    SMTP_USER="",
    SMTP_PASSWORD="",
    EMAIL_FROM="",
    REDIS_URL="",
    WRITES_PER_MINUTE="100000",  # tests are quicker than people
    YAHOO_BASE_URL="https://query1.finance.yahoo.com",
)

import pytest  # noqa: E402
import responses  # noqa: E402
from alembic.config import Config  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402
from sqlalchemy import text  # noqa: E402

from alembic import command  # noqa: E402
from app.clients import yahoo_client  # noqa: E402
from app.core.security import create_access_token, hash_password  # noqa: E402
from app.db.base import Base  # noqa: E402
from app.db.session import SessionLocal, engine  # noqa: E402
from app.main import app  # noqa: E402
from app.models import Mutual_Funds, Users  # noqa: E402
from app.services import (  # noqa: E402
    fund_facts_service,
    fund_portfolio_service,
    kept_answers,
    kept_reads,
    nav_service,
    rate_limiter,
    statement_process,
    statement_reader,
    stock_detail_service,
    username_service,
    voice_models,
)
from app.services.rate_limiter import chat_throttle, entry_throttle, voice_throttle  # noqa: E402
from tests.helpers import TODAY  # noqa: E402

BACKEND = Path(__file__).resolve().parents[1]
PASSWORD = "correct horse battery"
PASSWORD_HASH = hash_password(PASSWORD)  # hashing is slow on purpose, so do it once


@pytest.fixture(scope="session", autouse=True)
def schema():
    """Build the tables with the real migrations, so the migrations are tested too."""
    with engine.begin() as connection:
        connection.execute(text("DROP SCHEMA public CASCADE; CREATE SCHEMA public"))
    command.upgrade(Config(str(BACKEND / "alembic.ini")), "head")


@pytest.fixture(autouse=True)
def clean_state(schema):
    names = ", ".join(table.name for table in Base.metadata.sorted_tables)
    with engine.begin() as connection:
        connection.execute(text(f"TRUNCATE {names} RESTART IDENTITY CASCADE"))
    for limiter in rate_limiter.LIMITERS:
        limiter.reset()
    username_service.known.forget()
    kept_answers.forget()
    kept_reads.forget()
    entry_throttle.reset()
    chat_throttle.reset()
    voice_throttle.reset()
    voice_models.reset()


@pytest.fixture(autouse=True)
def read_here(request, monkeypatch):
    """Starting a process for every statement would take long. test_statement_process.py does."""
    if "own_process" not in request.fixturenames:
        monkeypatch.setattr(
            statement_process,
            "read",
            lambda _, content, password, is_card=None: statement_reader.read(content, password, is_card),
        )


@pytest.fixture
def own_process():
    """Opens statements in a process of their own, as the app does."""


# Every module that asks for today's date. Fixing it keeps results the same on any day.
USES_TODAY = [
    "app.schemas.accounts",
    "app.schemas.transactions",
    "app.routers.public_ids",
    "app.services.kept_reads",
    "app.services.account_service",
    "app.services.balance_service",
    "app.services.entry_check_service",
    "app.services.fund_detail_service",
    "app.services.goal_progress_service",
    "app.services.goal_service",
    "app.services.goal_sources",
    "app.services.holding_service",
    "app.services.insight_service",
    "app.services.investment_overview_service",
    "app.services.investment_service",
    "app.services.investment_valuation",
    "app.services.lots",
    "app.services.nav_service",
    "app.services.spending_service",
    "app.services.statement_service",
    "app.services.stock_service",
    "app.services.planned_service",
    "app.services.portfolio_service",
    "app.services.payment_change_service",
    "app.services.chat_service",
    "app.services.recurring_service",
    "app.services.sip_assets",
    "app.services.sip_service",
    "app.services.daily_service",
    "app.services.voice_request_service",
    "app.services.voice_service",
    "app.services.loan_service",
    "app.services.wealth_service",
    "app.services.widget_service",
]


@pytest.fixture(autouse=True)
def round_figures(request, monkeypatch):
    """Most tests buy for round amounts at round NAVs, so they go without stamp duty. test_stamp_duty.py has it."""
    if "with_stamp_duty" not in request.fixturenames:
        monkeypatch.setattr("app.calculations.stamp_duty.SINCE", date.max)


@pytest.fixture
def with_stamp_duty():
    """Takes the duty out of every purchase of a fund, as the app does."""


@pytest.fixture
def set_today(monkeypatch):
    def move(day: date) -> None:
        for module in USES_TODAY:
            monkeypatch.setattr(f"{module}.today", lambda: day)

    return move


@pytest.fixture(autouse=True)
def fixed_today(set_today):
    set_today(TODAY)


@pytest.fixture(autouse=True)
def nav_folder(monkeypatch, tmp_path):
    """An empty NAV folder per test."""
    monkeypatch.setattr("app.core.config.settings.NAV_HISTORY_DIR", tmp_path)
    nav_service.forget_fetches()
    fund_portfolio_service.forget_catalogue()
    fund_portfolio_service.forget_isins()
    fund_facts_service.forget()
    stock_detail_service.forget()
    monkeypatch.setattr(fund_portfolio_service, "PAUSE_SECONDS", 0)
    return tmp_path


@pytest.fixture(autouse=True)
def network():
    """Any outside request fails unless the test registers an answer for it."""
    with responses.RequestsMock(assert_all_requests_are_fired=False) as mock:
        yield mock


@pytest.fixture
def db():
    with SessionLocal() as session:
        yield session


@pytest.fixture
def client():
    return TestClient(app, follow_redirects=False)


@pytest.fixture
def make_user(db):
    def make(email="asha@example.com", **fields) -> Users:
        user = Users(**{"email": email, "password_hash": PASSWORD_HASH, "first_name": "Asha", **fields})
        db.add(user)
        db.commit()
        return user

    return make


def auth_headers(user: Users) -> dict[str, str]:
    return {"Authorization": f"Bearer {create_access_token(user.public_id, user.password_hash)}"}


@pytest.fixture
def user(make_user):
    return make_user()


@pytest.fixture
def api(user):
    """A client that is logged in as `user`."""
    return TestClient(app, headers=auth_headers(user))


@pytest.fixture
def other_api(make_user):
    """A client that is logged in as somebody else."""
    return TestClient(app, headers=auth_headers(make_user("other@example.com")))


@pytest.fixture
def add_account(api):
    """Adds an account and answers with it. HDFC with ₹10,000 since 1 January unless told otherwise."""

    def add(name="HDFC", balance="10000", client=api, **fields) -> dict:
        details = {"type": "SAVINGS", "name": name, "opening_balance": balance, "opened_on": "2024-01-01", **fields}
        response = client.post("/accounts", json=details)
        assert response.status_code == 201, response.text
        return response.json()

    return add


@pytest.fixture
def add_entry(api):
    """Adds a transaction without waiting five seconds between two of them."""

    def add(account: dict, amount="100", client=api, **fields) -> dict:
        details = {
            "kind": "EXPENSE",
            "account_id": account["id"],
            "amount": amount,
            "entry_date": "2024-01-31",
            **fields,
        }
        entry_throttle.reset()
        response = client.post("/entries", json=details)
        assert response.status_code == 201, response.text
        return response.json()

    return add


@pytest.fixture
def make_fund(db):
    def make(
        scheme_code=100, name="Test Flexi Cap Fund - Direct Plan - Growth", nav="20", on=date(2024, 1, 31), **fields
    ):
        fund = Mutual_Funds(
            **{
                "scheme_code": scheme_code,
                "scheme_name": name,
                "fund_house": "Test Mutual Fund",
                "category": "Equity Scheme - Flexi Cap Fund",
                "latest_nav": nav,
                "latest_nav_date": on,
                **fields,
            }
        )
        db.add(fund)
        db.commit()
        return fund

    return make


@pytest.fixture(autouse=True)
def forget_prices_during_the_day():
    yahoo_client._during_the_day.cache_clear()
