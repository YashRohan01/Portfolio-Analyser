"""Limits on requests and wrong passwords, input that tries to break in, and headers."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select
from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.core.config import Settings, settings
from app.core.errors import TooManyAttempts
from app.core.protection import network_of
from app.main import app
from app.models import AccountEntries, Users
from app.services import rate_limiter
from app.services.rate_limiter import Counter, RateLimiter
from tests.conftest import PASSWORD
from tests.test_auth import NEW_USER, login

ATTACKS = [
    "' OR '1'='1",
    "'; DROP TABLE account_entries; --",
    "x') UNION SELECT email, password_hash FROM users --",
    "%' OR 1=1 --",
    '" OR ""="',
    "\\'; SELECT pg_sleep(5); --",
]


@pytest.fixture
def clock(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(rate_limiter.time, "monotonic", lambda: now[0])
    return lambda seconds: now.__setitem__(0, now[0] + seconds)


# ---------- The limiter ----------


def test_a_limit_gives_way_as_time_passes(clock):
    limiter = RateLimiter(2, 60)
    limiter.take("a")
    clock(20)
    limiter.take("a")
    with pytest.raises(TooManyAttempts, match="Try again in 40 seconds") as refused:
        limiter.take("a")
    assert refused.value.retry_after == 40
    limiter.take("b")  # everyone has their own
    clock(40)
    limiter.take("a")
    with pytest.raises(TooManyAttempts):
        limiter.take("a")


def test_old_keys_are_forgotten_so_they_can_not_fill_the_memory(clock, monkeypatch):
    monkeypatch.setattr(Counter, "MANY_KEYS", 10)
    limiter = RateLimiter(5, 60)
    for number in range(50):
        limiter.record(f"key{number}")
        clock(10)
    assert len(limiter._counter._times) <= 11


# ---------- Wrong passwords ----------


def test_the_tries_that_are_left_are_counted_down(client, user, clock):
    answers = [login(client, password="wrong").json()["detail"] for _ in range(5)]
    assert answers[0] == "Wrong email or password. 4 tries left."
    assert answers[3] == "Wrong email or password. 1 try left."
    assert answers[4].endswith("Wait 15 minutes, then try again.")
    refused = login(client)
    assert (refused.status_code, refused.headers["retry-after"]) == (429, "900")
    assert refused.json()["detail"] == "Too many wrong passwords. Try again in 15 minutes."
    clock(15 * 60)
    assert login(client).status_code == 200


def test_unknown_emails_are_limited_the_same_way(client):
    answers = [login(client, "nobody@example.com", "wrong") for _ in range(6)]
    assert answers[0].json()["detail"] == "Wrong email or password. 4 tries left."
    assert answers[-1].status_code == 429


def test_one_address_can_not_try_many_accounts(client, user):
    codes = [login(client, f"person{number}@example.com", "wrong").status_code for number in range(21)]
    assert codes == [401] * 20 + [429]
    assert login(client).status_code == 429


def test_one_account_can_not_be_guessed_from_many_addresses(user):
    codes = [
        login(TestClient(app, client=(f"10.0.0.{number}", 1)), password="wrong").status_code for number in range(51)
    ]
    assert codes == [401] * 50 + [429]


def test_the_current_password_can_not_be_guessed_in_an_open_browser(api, user):
    change = {"current_password": "wrong", "new_password": "a new password"}
    answers = [api.post("/users/me/password", json=change) for _ in range(6)]
    assert [answer.status_code for answer in answers] == [401] * 5 + [429]
    assert api.post("/users/me/deactivate", json={"password": PASSWORD}).status_code == 429


def test_new_accounts_are_limited(client):
    codes = [
        client.post("/users/create-new-user", json={**NEW_USER, "email": f"new{number}@example.com"}).status_code
        for number in range(11)
    ]
    assert codes == [201] * 10 + [429]


# ---------- All requests ----------


def test_each_user_has_their_own_limit(api, other_api, monkeypatch):
    monkeypatch.setattr(settings, "REQUESTS_PER_MINUTE", 3)
    codes = [api.get("/users/me").status_code for _ in range(4)]
    assert codes == [200] * 3 + [429]
    assert other_api.get("/users/me").status_code == 200


def test_requests_without_a_login_are_limited_by_address(client, monkeypatch):
    monkeypatch.setattr(settings, "GUEST_REQUESTS_PER_MINUTE", 3)
    made_up = [{"Authorization": f"Bearer made-up-{number}"} for number in range(3)]
    assert [client.get("/users/me", headers=headers).status_code for headers in made_up] == [401] * 3
    refused = client.get("/auth/config", headers={"Origin": "http://localhost:5173"})
    assert refused.status_code == 429
    assert int(refused.headers["retry-after"]) > 0
    assert refused.headers["access-control-allow-origin"] == "http://localhost:5173"  # so the page can say why
    assert client.get("/health").status_code == 200


# ---------- Breaking in ----------


@pytest.mark.parametrize("attack", ATTACKS)
def test_sql_in_any_text_stays_text(api, client, db, user, add_account, add_entry, attack):
    hdfc = add_account()
    entry = add_entry(hdfc, payee=attack, note=attack)
    assert (entry["payee"], entry["note"]) == (attack, attack)
    add_entry(hdfc, payee="Tea")
    assert login(client, attack, attack).status_code == 401
    found = api.get("/entries", params={"q": attack}).json()
    assert [item["payee"] for item in found["items"]] == [attack]
    for path, name in (
        ("/entries/payees", "q"),
        ("/rules", "q"),
        ("/mf/search", "q"),
        ("/mf/search", "house"),
        ("/mf/houses", "q"),
        ("/portfolio/holdings", "q"),
        ("/portfolio/analysis/inside", "q"),
        ("/categories/suggestion", "payee"),
        ("/users/me/username/check", "username"),
    ):
        assert api.get(path, params={name: attack}).status_code == 200, path
    assert api.get("/portfolio/holdings", params={"sort": attack}).status_code == 422
    assert db.scalar(select(func.count()).select_from(AccountEntries)) == 2
    assert db.scalar(select(func.count()).select_from(Users)) == 1


def test_no_query_is_put_together_from_text():
    from tests.conftest import BACKEND

    for file in (BACKEND / "app").rglob("*.py"):
        source = file.read_text()
        for way in ("text(f", "execute(f", 'execute("', "literal_column", "exec_driver_sql"):
            assert way not in source.replace("_text(f", ""), f"{file.name} uses {way}"


def test_a_number_that_is_too_large_is_refused_politely(api):
    response = api.get("/mf/99999999999999999999")
    assert response.status_code in (404, 422)
    assert "psycopg" not in response.text and "SELECT" not in response.text


# ---------- What is sent along ----------


def test_wrong_input_is_not_repeated(client):
    response = client.post("/users/create-new-user", json={**NEW_USER, "email": "nope", "password": "my-secret-words"})
    assert response.status_code == 422
    assert "my-secret-words" not in response.text
    assert "nope" not in response.text


@pytest.mark.parametrize("path", ["/accounts", "/health", "/auth/config", "/nothing-here"])
def test_answers_are_private(api, path):
    headers = api.get(path).headers
    assert headers["cache-control"] == "no-store"
    assert headers["x-content-type-options"] == "nosniff"
    assert headers["x-frame-options"] == "DENY"
    assert headers["referrer-policy"] == "no-referrer"


# ---------- Losing the database ----------


class _Refused(Exception):
    def __init__(self, message, pgcode=None):
        super().__init__(message)
        self.pgcode = pgcode


@pytest.mark.parametrize(("pgcode", "status"), [(None, 503), ("57014", 500)])
def test_a_lost_database_is_said_in_words(api, monkeypatch, pgcode, status):
    def fail(*_, **__):
        raise OperationalError("SELECT 1", {}, _Refused("could not translate host name", pgcode))

    monkeypatch.setattr(Session, "scalars", fail)  # how the list of SIPs is read
    response = TestClient(app, headers=api.headers, raise_server_exceptions=False).get("/sips")
    assert response.status_code == status
    if status == 503:
        assert "can't reach its database" in response.json()["detail"]
        assert response.headers["Retry-After"] == "5"
        assert "host name" not in response.text


# ---------- What is sent in ----------


def test_a_request_that_is_too_large_is_refused(api, add_account):
    note = {"kind": "EXPENSE", "account_id": add_account()["id"], "amount": "1", "entry_date": "2024-01-31"}
    answer = api.post("/entries", json={**note, "note": "a" * 1_100_000})
    assert (answer.status_code, answer.json()["detail"][:16]) == (413, "This is too much")
    assert answer.headers["cache-control"] == "no-store"

    def in_pieces():  # without saying beforehand how much it is
        for _ in range(12):
            yield b" " * 100_000

    answer = api.post("/entries", content=in_pieces(), headers={"Content-Type": "application/json"})
    assert answer.status_code == 413


def test_files_can_be_larger(api):
    sent = {"file": ("a.csv", b"Date,Narration\n" + b"x" * 2_000_000)}
    assert api.post("/statements/look", files=sent).status_code == 422  # read, and no statement


def test_a_character_the_database_can_not_store_is_refused(api, add_account):
    note = {"kind": "EXPENSE", "account_id": add_account()["id"], "amount": "1", "entry_date": "2024-01-31"}
    assert api.post("/entries", json={**note, "note": "a\0b"}).status_code == 422
    for path in ("/entries", "/entries/payees", "/mf/search"):
        assert api.get(path, params={"q": "ab\0"}).status_code == 422, path


@pytest.mark.parametrize(
    ("address", "counts_as"),
    [
        ("203.0.113.7", "203.0.113.7"),
        ("2001:db8:1:2:aaaa::1", "2001:db8:1:2::/64"),
        ("2001:db8:1:2:bbbb::9", "2001:db8:1:2::/64"),
        ("2001:db8:1:3::1", "2001:db8:1:3::/64"),
        ("::ffff:203.0.113.7", "203.0.113.7"),
        ("testclient", "testclient"),
    ],
)
def test_all_addresses_of_one_ipv6_network_count_as_one(address, counts_as):
    assert network_of(address) == counts_as


# ---------- Settings ----------

SAFE = {"DATABASE_URL": "postgresql://x/y", "JWT_SECRET": "j" * 40, "ADMIN_TOKEN": "a" * 40, "ENVIRONMENT": "prod"}


@pytest.mark.parametrize(
    "wrong",
    [
        {"JWT_SECRET": "short"},
        {"JWT_SECRET": "replace-me-with-a-long-random-string"},
        {"ADMIN_TOKEN": "j" * 40},
        {"ENVIRONMENT": "dev", "FRONTEND_URL": "https://kosh.example"},
    ],
)
def test_it_does_not_start_online_with_unsafe_settings(wrong):
    Settings(_env_file=None, **SAFE)
    with pytest.raises(ValueError, match="Too easy to guess|ENVIRONMENT=prod"):
        Settings(_env_file=None, **{**SAFE, **wrong})
