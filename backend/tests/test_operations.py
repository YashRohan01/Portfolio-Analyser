"""What runs the app rather than what it shows: checks, numbers, logs, and several server processes together."""

import asyncio
import json
import logging
import os
import time
from typing import Annotated

import httpx
import pytest
import redis
from anyio.to_thread import current_default_thread_limiter
from fastapi import Depends, FastAPI
from pydantic import ValidationError
from sqlalchemy import text
from sqlalchemy.exc import OperationalError
from sqlalchemy.exc import TimeoutError as NoConnection

from app.core import shared, watching
from app.core.config import Settings, settings
from app.core.errors import TooManyAttempts
from app.core.scheduler import Scheduler
from app.db.session import MOST, THREADS, ask_once, engine
from app.dependencies import DbSession
from app.services import kept_answers
from app.services.rate_limiter import RateLimiter, SharedLimit, Throttle

ADMIN = {"X-Admin-Token": "test-admin-token"}

# ---------- Checks and numbers ----------


def test_ready_says_what_can_be_reached(client, monkeypatch):
    assert client.get("/ready").json() == {"database": "ok", "redis": "not used"}

    def lost():
        raise OperationalError("SELECT 1", {}, Exception("gone"))

    monkeypatch.setattr(engine, "connect", lost)
    answer = client.get("/ready")
    assert (answer.status_code, answer.json()["database"]) == (503, "unreachable")
    assert client.get("/health").status_code == 200  # a restart wouldn't help


def test_a_request_has_a_name_and_says_how_long_it_took(api):
    answer = api.get("/accounts")
    assert len(answer.headers["x-request-id"]) == 16
    assert answer.headers["server-timing"].startswith("app;dur=")
    assert "trips" in answer.headers["server-timing"]
    assert api.get("/accounts", headers={"X-Request-ID": "from-the-proxy"}).headers["x-request-id"] == "from-the-proxy"
    made_up = 'x"\n{"severity": "none"}'.replace("\n", " ")
    assert api.get("/accounts", headers={"X-Request-ID": made_up}).headers["x-request-id"] != made_up


def test_numbers_need_the_admin_token_and_name_nobody(client, api, user, add_account):
    account = add_account()
    api.get(f"/accounts/{account['id']}")
    api.get(f"/accounts/{account['id']}")
    assert client.get("/metrics").status_code == 401
    numbers = client.get("/metrics", headers=ADMIN).text
    assert 'path="/accounts/{account_id}"' in numbers
    assert 'kosh_kept_answers_total{found="yes"}' in numbers
    assert account["id"] not in numbers and user.email not in numbers


def test_numbers_that_cannot_be_written_break_no_request(api, monkeypatch, caplog):
    """As on a host where their folder is missing."""

    def no_folder(*_):
        raise FileNotFoundError("/tmp/kosh-metrics/counter_10.db")

    for numbers in (watching.SECONDS, watching.TRIPS, watching.ANSWERS):
        monkeypatch.setattr(numbers, "labels", no_folder)
    monkeypatch.setattr(watching, "_is_broken", False)
    assert [api.get("/accounts").status_code for _ in range(2)] == [200, 200]
    assert caplog.text.count("can't be written down") == 1


def test_a_line_of_the_log_is_json_without_what_was_asked(api, caplog):
    with caplog.at_level(logging.INFO, "kosh.requests"):
        api.get("/entries", params={"q": "secret payee"})
    [record] = [item for item in caplog.records if item.name == "kosh.requests"]
    line = json.loads(watching.OneLineOfJson().format(record))
    assert (line["path"], line["status"], line["severity"]) == ("/entries", 200, "INFO")
    assert "secret" not in json.dumps(line)


def test_a_slow_request_stands_out(api, caplog, monkeypatch):
    monkeypatch.setattr(settings, "SLOW_REQUEST_MS", -1)
    api.get("/accounts")
    assert any(item.levelname == "WARNING" and "(slow)" in item.getMessage() for item in caplog.records)


def test_when_every_connection_is_in_use_kosh_says_that_it_is_busy(api, monkeypatch):
    def full(*_, **__):
        raise NoConnection("QueuePool limit reached")

    monkeypatch.setattr("app.dependencies.ask_once", full)
    answer = api.get("/accounts")
    assert (answer.status_code, answer.headers["retry-after"]) == (503, "5")
    assert "very busy" in answer.json()["detail"]


def test_a_connection_that_was_lost_while_idle_goes_unnoticed(api, db):
    from sqlalchemy import text

    assert api.get("/accounts").status_code == 200
    db.execute(
        text("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database()"
             " AND pid <> pg_backend_pid()")
    )  # fmt: skip
    db.commit()
    assert api.get("/accounts").status_code == 200


# ---------- Limits ----------


def test_changes_have_a_smaller_limit_than_looking(api, monkeypatch):
    monkeypatch.setattr(settings, "WRITES_PER_MINUTE", 2)
    codes = [api.post("/accounts", json={}).status_code for _ in range(3)]
    assert codes == [422, 422, 429]
    answer = api.get("/accounts")
    assert answer.status_code == 200
    assert (answer.headers["ratelimit-limit"], answer.headers["ratelimit-remaining"]) == ("300", "297")


def test_several_processes_need_redis():
    with pytest.raises(ValidationError, match="REDIS_URL"):
        Settings(WEB_CONCURRENCY=2, REDIS_URL="")
    with pytest.raises(ValidationError, match="DB_CONNECTIONS"):
        Settings(WEB_CONCURRENCY=4, DB_CONNECTIONS=2, REDIS_URL="redis://redis")


# ---------- With Redis ----------

TEST_REDIS_URL = os.environ.get("TEST_REDIS_URL", "")
needs_redis = pytest.mark.skipif(not TEST_REDIS_URL, reason="TEST_REDIS_URL is not set")


@pytest.fixture
def together(monkeypatch):
    """Redis as several processes would share it. Its database is emptied, so it has to be one for tests."""
    from pydantic import SecretStr

    monkeypatch.setattr(settings, "REDIS_URL", SecretStr(TEST_REDIS_URL))
    shared.forget()
    connection = redis.Redis.from_url(TEST_REDIS_URL)
    connection.flushdb()
    yield connection
    connection.flushdb()
    shared.forget()


def twins(make):
    """The same limit in two processes."""
    first, second = make(), make()
    second._counter._prefix = first._counter._prefix
    return first, second


@needs_redis
def test_processes_count_together(together):
    first, second = twins(lambda: RateLimiter(3, 60, "wrong passwords"))
    assert (first.record("a"), second.record("a")) == (2, 1)
    first.check("a")
    assert second.take("a") == 0
    with pytest.raises(TooManyAttempts, match="Too many wrong passwords") as refused:
        first.take("a")
    assert 58 <= refused.value.retry_after <= 60
    first.take("b")
    second.reset("a")
    first.check("a")


@needs_redis
def test_a_turn_is_given_back_for_all_processes(together):
    first, second = twins(lambda: Throttle(5, "add a transaction"))
    with pytest.raises(RuntimeError), first.turn(1):
        raise RuntimeError
    with second.turn(1), pytest.raises(TooManyAttempts):
        first.take(1)


@needs_redis
def test_a_key_that_all_share(together):
    first, second = twins(SharedLimit)
    assert first.take(2) and second.take(2) and not first.take(2)
    assert second.room(5) == 3 and second.wait(3, 5) == 0 and second.wait(4, 5) > 0


@needs_redis
def test_kept_answers_and_new_prices_are_shared(together, api, add_account, add_entry):
    account = add_account()
    assert api.get("/accounts").headers["x-cache"] == "MISS"
    assert api.get("/accounts").headers["x-cache"] == "HIT"
    [key] = together.keys("kosh:answer:*")
    assert 0 < together.ttl(key) <= kept_answers.KEEP_SECONDS
    together.incr(kept_answers.PRICES)  # another process saved new prices
    assert api.get("/accounts").headers["x-cache"] == "MISS"
    add_entry(account)
    assert api.get("/accounts").headers["x-cache"] == "MISS"


@needs_redis
def test_only_one_process_runs_the_scheduled_job(together):
    turns = [Scheduler(lambda: None, 3600)._is_ours() for _ in range(3)]
    assert turns == [True, False, False]


def test_without_redis_everything_goes_on(api, client, monkeypatch, add_account):
    """It is switched on, but gone. Each process then counts for itself."""
    from pydantic import SecretStr

    monkeypatch.setattr(settings, "REDIS_URL", SecretStr("redis://127.0.0.1:1/0"))
    shared.forget()
    try:
        add_account()
        assert [api.get("/accounts").status_code for _ in range(3)] == [200] * 3
        assert client.get("/ready").json() == {"database": "ok", "redis": "unreachable"}
        monkeypatch.setattr(settings, "REQUESTS_PER_MINUTE", 1)
        assert api.get("/accounts").status_code == 429
        assert Scheduler(lambda: None, 3600)._is_ours()
    finally:
        shared.forget()


def asks_first(db: DbSession) -> int:
    return ask_once(db, lambda db: db.scalar(text("SELECT 1")))


def test_a_crowd_never_keeps_done_requests_from_answering():
    """Those who wait for a connection must not take the threads that those who have one need to write their answer."""
    small = FastAPI()

    @small.get("/")
    def answer(user: Annotated[int, Depends(asks_first)], db: DbSession) -> list[int]:
        return [user, db.scalar(text("SELECT 1 FROM pg_sleep(0.01)"))]  # still has its connection

    async def crowd() -> list[int]:
        current_default_thread_limiter().total_tokens = THREADS
        async with httpx.AsyncClient(transport=httpx.ASGITransport(small), base_url="http://test") as client:
            answers = await asyncio.gather(*(client.get("/", timeout=None) for _ in range(20 * MOST)))
        return [answer.status_code for answer in answers]

    begin = time.monotonic()
    assert set(asyncio.run(crowd())) == {200}
    assert time.monotonic() - begin < 8  # waiting for a connection ends after 10
