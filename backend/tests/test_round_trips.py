"""How often a request goes to the database. Each time takes about 0.13 seconds when it is in another country, so
saving a hundred purchases must not take a hundred trips."""

import pytest
from sqlalchemy import create_engine, event, select, text

from app.db.session import engine
from app.models import SipInstallments, StockTransactions, Transactions
from tests.helpers import D, rows
from tests.test_recurring import PPF
from tests.test_sips import fund  # noqa: F401
from tests.test_sips import plan as fund_plan
from tests.test_stock_sips import create as create_stock_sip
from tests.test_stocks import yahoo  # noqa: F401
from tests.test_wealth import add_investment

WEEKLY = {"interval_unit": "WEEK", "installment_count": None, "end_date": None}


@pytest.fixture
def trips():
    """Counts what is sent to the database while it is called."""
    sent = []

    def note(_connection, _cursor, statement, *_):
        sent.append(statement)

    def count(action) -> int:
        sent.clear()
        action()
        return len(sent)

    event.listen(engine, "before_cursor_execute", note)
    yield count
    event.remove(engine, "before_cursor_execute", note)


def create_fund_sip(api, start_date):
    response = api.post("/sips", json=fund_plan(start_date=start_date, **WEEKLY))
    assert response.status_code == 201, response.text
    return response.json()


def test_a_long_stock_sip_takes_as_many_trips_as_a_short_one(api, db, trips):
    create_stock_sip(api)  # fetches the prices
    short = trips(lambda: create_stock_sip(api, start_date="2024-01-10", **WEEKLY))
    typed = [{"sequence": n, "date": f"2023-11-{10 + 7 * n}", "nav": "104", "units": "10"} for n in range(3)]
    long = trips(lambda: create_stock_sip(api, start_date="2023-11-10", changed=typed, **WEEKLY))
    assert long == short < 20
    bought = db.scalars(select(StockTransactions).order_by(StockTransactions.id.desc()).limit(12)).all()
    assert len({item.sip_id for item in bought}) == 1 and bought[-1].price == D(104)


def test_a_long_fund_sip_takes_as_many_trips_as_a_short_one(api, db, trips, fund):  # noqa: F811
    create_fund_sip(api, "2024-01-22")
    short = trips(lambda: create_fund_sip(api, "2024-01-22"))
    long = trips(lambda: create_fund_sip(api, "2024-01-01"))
    assert long == short < 20
    # Each place in the plan leads to its own purchase
    pairs = db.execute(
        select(SipInstallments.purchase_date, Transactions.txn_date)
        .join(Transactions, Transactions.id == SipInstallments.transaction_id)
        .where(SipInstallments.sip_id == Transactions.sip_id)
    ).all()
    assert len(pairs) == 2 + 2 + 5 and all(planned == bought for planned, bought in pairs)


def test_changing_many_purchases_takes_as_many_trips_as_one(api, trips, fund):  # noqa: F811
    sip = create_fund_sip(api, "2024-01-01")
    ids = [item["id"] for item in rows(api, f"/sips/{sip['id']}/installments")]

    def change(chosen, nav):
        response = api.patch(f"/sips/{sip['id']}/installments", json={"ids": chosen, "nav": nav})
        assert response.status_code == 200, response.text

    assert trips(lambda: change(ids, "11")) == trips(lambda: change(ids[:1], "12"))


def test_past_payments_into_an_investment_are_added_together(api, add_account, trips):
    account, ppf = add_account(opened_on="2023-01-01"), add_investment(api, None, "PPF", PPF)

    def add(start):
        details = {"name": "PPF", "amount": "500", "account_id": account["id"], "investment_id": ppf}
        details |= {"interval_count": 1, "interval_unit": "MONTH", "start_date": start, "add_past": True}
        response = api.post("/recurring", json=details)
        assert response.status_code == 204, response.text

    assert trips(lambda: add("2023-02-05")) == trips(lambda: add("2023-12-05"))
    assert api.get(f"/accounts/{account['id']}").json()["balance"] == f"{10000 - 500 * (12 + 2)}.00"


@pytest.mark.parametrize("was_closed", [False, True])
def test_a_connection_that_waited_is_checked_before_it_is_used(was_closed, monkeypatch):
    ask = text("SELECT pg_backend_pid()")
    engine.dispose()
    with engine.connect() as connection:
        process = connection.scalar(ask)
    if was_closed:  # by the server, as a pooler does after a while
        outside = create_engine(engine.url)
        with outside.begin() as connection:
            connection.execute(text("SELECT pg_terminate_backend(:process)"), {"process": process})
        outside.dispose()
    monkeypatch.setattr("app.db.session.TRUSTED_SECONDS", 0)
    with engine.connect() as connection:
        assert (connection.scalar(ask) == process) is not was_closed


def test_many_told_transactions_take_as_many_trips_as_two(api, trips, add_account):
    from app.services.rate_limiter import entry_throttle

    accounts = [add_account()["id"], add_account(name="ICICI")["id"]]

    def add(count):
        entry_throttle.reset()
        shared = {"kind": "EXPENSE", "amount": "5", "entry_date": "2024-01-30"}
        entries = [{**shared, "account_id": accounts[n % 2], "payee": f"Shop {n}"} for n in range(count)]
        response = api.post("/entries/several", json={"entries": entries})
        assert response.status_code == 204, response.text

    add(2)  # the first creates the categories
    assert trips(lambda: add(30)) == trips(lambda: add(2)) < 20
