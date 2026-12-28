"""Answers that are kept: found again quickly, and never after something changed."""

import re
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, text

from app.calculations.price_series import PriceSeries
from app.core.config import settings
from app.db.base import Base
from app.db.session import SessionLocal, engine
from app.main import app
from app.models import DataVersions, Users
from app.models.data_versions import SPENDING_TABLES
from app.services import kept_answers, kept_reads, nav_service, sip_service
from tests.conftest import auth_headers
from tests.helpers import D, weekday_navs, write_navs
from tests.test_activity import SHARED

# Rows of a user that no kept answer shows, and why
NOT_COUNTED = {
    "activity_changes": "always written with a row of activities",
    "data_versions": "the count itself",
    "families": "answers about a family are never kept",
    "family_members": "answers about a family are never kept",
    "family_invites": "answers about a family are never kept",
    "refresh_tokens": "the login",
    "users": "read for every request",
    "voice_requests": "never shown",
}


@pytest.fixture
def fund(make_fund):
    write_navs(100, weekday_navs(date(2023, 1, 2), date(2024, 1, 31), step=0.01))
    return make_fund()


@pytest.fixture
def queries():
    sent = []

    def note(_connection, _cursor, statement, *_):
        sent.append(statement)

    event.listen(engine, "before_cursor_execute", note)
    yield sent
    event.remove(engine, "before_cursor_execute", note)


def buy(api, amount="1000"):
    body = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2024-01-10", "amount": amount}
    response = api.post("/transactions", json=body)
    assert response.status_code == 201, response.text


def ask(api, path):
    response = api.get(path)
    assert response.status_code == 200, response.text
    return response.headers["x-cache"], response.json()


# ---------- What is counted ----------


def test_every_table_with_rows_of_a_user_raises_their_version():
    """A new table needs SELECT count_changes('its_name') in its migration, or old answers would be shown."""
    query = "SELECT tgrelid::regclass::text, count(*) FROM pg_trigger WHERE tgname LIKE 'count\\_%' GROUP BY 1"
    with engine.connect() as connection:
        counted = dict(connection.execute(text(query)).all())
    assert set(counted.values()) == {3}  # for adding, changing and deleting
    assert set(Base.metadata.tables) == counted.keys() | NOT_COUNTED.keys() | SHARED


def test_an_expense_leaves_the_version_of_the_assets_alone(db, user, fund, api, add_account, add_entry):
    def versions():
        db.rollback()
        row = db.get(DataVersions, user.id, populate_existing=True)
        return row.version, row.assets_version

    hdfc = add_account()
    before = versions()
    add_entry(hdfc)
    after_expense = versions()
    buy(api)
    after_purchase = versions()
    assert after_expense[0] > before[0] and after_expense[1] == before[1]
    assert after_purchase[0] > after_expense[0] and after_purchase[1] > after_expense[1]


# ---------- Answers ----------


def test_a_second_look_takes_one_query(api, fund, add_account, add_entry, queries):
    add_entry(add_account())
    buy(api)
    for path in ("/wealth", "/portfolio/summary", "/entries", "/goals", "/accounts", "/recurring", "/activity"):
        first = ask(api, path)
        queries.clear()
        assert ask(api, path) == ("HIT", first[1]), path
        assert len(queries) == 1, path


@pytest.mark.parametrize(
    "path", ["/wealth", "/accounts", "/entries", "/entries/spending?since=2024-01-01&until=2024-01-31"]
)
def test_a_change_is_seen_at_once(api, add_account, add_entry, path):
    entry = add_entry(add_account(), amount="100")
    before = ask(api, path)[1]
    assert ask(api, path)[0] == "HIT"
    api.put(f"/entries/{entry['id']}", json={**entry, "amount": "250"})
    how, after = ask(api, path)
    assert how == "MISS" and after != before
    api.delete(f"/entries/{entry['id']}")
    assert ask(api, path)[1] not in (before, after)


def test_a_change_by_a_job_or_another_program_is_seen_at_once(api, user, add_account):
    account = add_account(name="HDFC")
    assert ask(api, "/accounts")[1][0]["name"] == "HDFC"
    with engine.begin() as connection:  # around everything this process knows
        connection.execute(text("UPDATE accounts SET name = 'ICICI' WHERE public_id = :id"), {"id": account["id"]})
    assert ask(api, "/accounts")[1][0]["name"] == "ICICI"


def test_a_row_that_belongs_to_a_parent_counts_too(api, db, fund):
    plan = {"scheme_code": 100, "amount": "1000", "interval_count": 1, "interval_unit": "MONTH"}
    sip = api.post("/sips", json={**plan, "start_date": "2023-10-10"}).json()
    path = f"/sips/{sip['id']}/installments"
    ask(api, path)
    assert ask(api, path)[0] == "HIT"
    db.execute(text("UPDATE sip_installments SET status = 'SKIPPED' WHERE sequence = 3"))
    db.commit()
    assert ask(api, path)[0] == "MISS"


def test_nobody_gets_the_answer_of_somebody_else(api, other_api, add_account):
    add_account(name="Mine")
    assert [item["name"] for item in ask(api, "/accounts")[1]] == ["Mine"]
    assert ask(other_api, "/accounts") == ("MISS", [])
    assert ask(other_api, "/accounts") == ("HIT", [])


def test_new_prices_are_seen_at_once(api, make_fund):
    write_navs(100, {"2024-01-10": "10", "2024-01-30": "11"})
    make_fund(nav="11", on=date(2024, 1, 30))
    buy(api)
    before = ask(api, "/portfolio/summary")[1]
    nav_service._save(100, nav_service._saved(100).with_points([(date(2024, 1, 31), D(20))]))
    how, after = ask(api, "/portfolio/summary")
    assert how == "MISS" and float(after["total"]["value"]) > 1.5 * float(before["total"]["value"])


def test_the_next_day_begins_anew(api, add_account, set_today):
    add_account()
    ask(api, "/wealth")
    set_today(date(2024, 2, 1))
    assert ask(api, "/wealth")[0] == "MISS"


def test_an_answer_without_its_prices_is_not_kept(api, make_fund, network):
    make_fund()  # its NAVs would have to come from mfapi, which doesn't answer
    from app.models import Transactions

    response = api.get("/portfolio/timeline", params={"benchmark": "NIFTY50"})
    assert response.headers["x-cache"] == "MISS"
    with engine.begin() as connection:
        connection.execute(
            Transactions.__table__.insert().values(
                user_id=1, scheme_code=100, txn_type="BUY", txn_date=date(2024, 1, 10), amount=100, nav=10, units=10
            )
        )
    assert ask(api, "/portfolio/timeline?benchmark=NIFTY50")[0] == "MISS"
    assert ask(api, "/portfolio/timeline?benchmark=NIFTY50")[0] == "MISS"


def test_a_family_and_searches_are_never_kept(api):
    assert "x-cache" not in api.get("/family").headers


def test_an_answer_is_packed_only_for_those_who_can_open_it(user, add_account):
    add_account()
    api = TestClient(app, headers=auth_headers(user))
    plain = api.get("/accounts", headers={"Accept-Encoding": "identity"})
    packed = api.get("/accounts", headers={"Accept-Encoding": "gzip"})
    assert "content-encoding" not in plain.headers
    assert packed.headers["content-encoding"] == "gzip"
    assert plain.json() == packed.json()
    assert "Accept-Encoding" in plain.headers["vary"]
    assert plain.headers["cache-control"] == "no-store"  # kept here, never in a browser


def test_a_refusal_is_not_kept(api, add_account):
    missing = "/accounts/nothing"
    assert [api.get(missing).status_code for _ in range(2)] == [404, 404]


def test_the_oldest_answers_make_room(monkeypatch):
    monkeypatch.setattr("app.core.config.settings.CACHE_MEGABYTES", 1)
    memory = kept_answers.Memory()
    for number in range(12):
        memory.put(str(number), b"x" * 100_000)
    assert memory.get("0") is None and memory.get("11") is not None
    assert memory._size <= 1_000_000


def test_a_kept_answer_ends_after_a_while(monkeypatch):
    now = [100.0]
    monkeypatch.setattr(kept_answers.time, "monotonic", lambda: now[0])
    memory = kept_answers.Memory()
    memory.put("a", b"1")
    now[0] += kept_answers.KEEP_SECONDS + 1
    assert memory.get("a") is None


# ---------- What requests share ----------


def test_requests_at_the_same_time_read_once(db, user):
    reads, together = [], threading.Barrier(3)

    @kept_reads.kept
    def slow(db, user_id):
        reads.append(user_id)
        return [user_id]

    def one(results):
        from app.db.session import SessionLocal

        with SessionLocal() as own:
            kept_reads.begin(own, user.id, 1, 1, "0")
            together.wait()
            results.append(slow(own, user.id))

    results = []
    threads = [threading.Thread(target=one, args=(results,)) for _ in range(3)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(10)
    assert results == [[user.id]] * 3 and reads == [user.id]


def test_whoever_changes_something_reads_for_themselves(db, user):
    reads = []

    @kept_reads.kept
    def count(db, user_id):
        reads.append(user_id)
        return len(reads)

    assert (count(db, user.id), count(db, user.id)) == (1, 2)  # not a GET, so nothing is kept
    kept_reads.begin(db, user.id, 1, 1, "0")
    assert (count(db, user.id), count(db, user.id)) == (3, 3)
    assert count(db, user.id + 1) == 4  # somebody else
    db.get(Users, user.id).first_name = "Asha K"
    db.flush()
    assert count(db, user.id) == 5


def test_rows_that_are_shared_outlive_the_request_that_read_them(api, fund, add_account):
    buy(api)
    hdfc = add_account()
    plan = {"scheme_code": 100, "amount": "1000", "interval_count": 1, "interval_unit": "MONTH"}
    api.post("/sips", json={**plan, "start_date": "2023-10-10", "account_id": hdfc["id"]})
    paths = (
        "/portfolio/upcoming",
        "/accounts/planned",
        "/recurring",
        "/sips",
        "/wealth/timeline",
        "/wealth",
        "/accounts",
    )
    shared = {path: ask(api, path)[1] for path in paths}
    for path in paths:
        kept_answers.forget()
        kept_reads.forget()
        assert ask(api, path)[1] == shared[path], path


def test_reading_ahead_doesnt_open_a_second_connection(db, user, fund):
    kept_reads.begin(db, user.id, 1, 1, "0")
    sip_service.list_all(db, user.id)
    assert engine.pool.checkedout() == 1
    db.rollback()


PORTFOLIO = ("/portfolio/summary", "/portfolio/timeline", "/portfolio/analysis", "/stocks/transactions", "/sips")
MONEY = ("/wealth", "/accounts", "/entries", "/goals", "/activity", "/recurring", "/categories", "/accounts/planned")


def test_an_expense_leaves_the_portfolio_ready(api, fund, add_account, add_entry):
    buy(api)
    account = add_account()
    for path in (*PORTFOLIO, *MONEY):
        assert ask(api, path)[0] == "MISS", path
    add_entry(account)
    assert {path: ask(api, path)[0] for path in PORTFOLIO} == dict.fromkeys(PORTFOLIO, "HIT")
    assert {path: ask(api, path)[0] for path in MONEY} == dict.fromkeys(MONEY, "MISS")
    buy(api, "2000")
    assert {path: ask(api, path)[0] for path in PORTFOLIO} == dict.fromkeys(PORTFOLIO, "MISS")


def test_the_database_counts_the_same_tables_as_spending(db):
    source = db.scalar(text("SELECT prosrc FROM pg_proc WHERE proname = 'count_change'"))
    assert set(re.search(r"TG_TABLE_NAME IN \((.*?)\)", source)[1].replace("'", "").split(", ")) == set(SPENDING_TABLES)


def test_a_price_history_is_only_copied_when_a_day_is_missing():
    known = PriceSeries([(date(2024, 1, 1), D("10")), (date(2024, 1, 3), D("12"))])
    assert known.with_points([(date(2024, 1, 3), D("99"))]) is known  # its own price stays
    more = known.with_points([(date(2024, 1, 2), D("11")), (date(2024, 1, 3), D("99"))])
    assert (more.dates, more.prices) == ([date(2024, 1, day) for day in (1, 2, 3)], [D("10"), D("11"), D("12")])
    assert len(known.dates) == 2


def test_prices_are_read_once_for_everybody(db):
    asked = []

    def load(keys):
        asked.append(set(keys))
        return {key: f"price of {key}" for key in keys}

    def read(user_id, prices, keys):
        with SessionLocal() as own:
            kept_reads.begin(own, user_id, 1, 1, prices)
            return kept_reads.for_everybody(own, "test", keys, load)

    read(1, "0", {"a"})
    assert read(2, "0", {"a", "b"}) == {"a": "price of a", "b": "price of b"}
    read(2, "1", {"a"})  # new prices were saved
    assert asked == [{"a"}, {"b"}, {"a"}]
    kept_reads.for_everybody(db, "test", {"a"}, load)  # a job reads for itself
    assert asked[-1] == {"a"} and len(asked) == 4


def test_waiting_for_a_turn_never_blocks_the_connection_it_needs():
    """Whoever works something out needs a connection. The only one is taken by somebody who waits for the same."""
    small = create_engine(settings.sqlalchemy_url, pool_size=1, max_overflow=0, pool_timeout=3)
    read = kept_reads.kept(lambda db, user_id: db.scalar(text("SELECT 1")))
    asks = threading.Event()
    first, second = (SessionLocal(bind=small) for _ in range(2))
    for db in (first, second):
        kept_reads.begin(db, 1, 1, 1, "0")
    first.connection()

    def other():
        asks.set()
        return read(second, 1)

    try:
        with ThreadPoolExecutor(1) as pool:
            answer = pool.submit(other)
            asks.wait()
            time.sleep(0.3)  # now it waits for the connection
            assert read(first, 1) == 1
            first.close()
            assert answer.result() == 1
    finally:
        first.close()
        second.close()
        small.dispose()
