from datetime import date

import pytest
from sqlalchemy import func, select

from app.models import Holdings, Transactions
from tests.helpers import D, rows, write_navs


@pytest.fixture(autouse=True)
def fund(make_fund):
    make_fund(100, nav="30", on=date(2024, 1, 31))
    write_navs(100, {"2019-01-01": "10", "2020-01-01": "20", "2020-01-06": "25", "2024-01-31": "30"})


def body(txn_type="BUY", on="2019-01-01", amount="1000", units=None, scheme_code=100):
    return {"scheme_code": scheme_code, "txn_type": txn_type, "txn_date": on, "amount": amount, "units": units}


def add(api, *args, **kwargs):
    response = api.post("/transactions", json=body(*args, **kwargs))
    assert response.status_code == 201, response.text
    return response.json()


def holding(db):
    db.expire_all()
    row = db.scalar(select(Holdings))
    return row.total_units, row.invested_amount, row.avg_nav


def test_buy_looks_up_the_nav_and_works_out_the_units(api, db):
    txn = add(api, amount="999.99")
    assert (txn["nav"], txn["units"], txn["nav_date"]) == ("10.000000", "99.999000", "2019-01-01")
    assert holding(db) == (D("99.999"), D("999.99"), D(10))


def test_buy_on_a_day_without_a_nav_uses_the_next_one(api):
    txn = add(api, on="2020-01-04")
    assert (txn["txn_date"], txn["nav_date"], txn["nav"]) == ("2020-01-04", "2020-01-06", "25.000000")


def test_units_from_the_statement_win(api):
    assert add(api, amount="1000", units="99.995")["units"] == "99.995000"


def test_sell_by_units_or_by_amount(api, db):
    add(api)
    assert add(api, "SELL", "2020-01-01", None, "10")["amount"] == "200.00"
    assert add(api, "SELL", "2020-01-01", "100")["units"] == "5.000000"
    assert holding(db) == (85, 850, 10)


@pytest.mark.parametrize(
    "change",
    [
        {"amount": "0"},
        {"amount": "-5"},
        {"amount": None},
        {"amount": None, "units": "5"},
        {"amount": "1.001"},
        {"txn_date": "2024-02-01"},
        {"txn_date": "yesterday"},
        {"txn_type": "GIFT"},
        {"txn_type": "SELL", "amount": None},
        {"units": "0"},
        {"scheme_code": "abc"},
    ],
)
def test_bad_input_is_refused(api, db, change):
    assert api.post("/transactions", json={**body(), **change}).status_code == 422
    assert db.scalar(select(func.count(Transactions.id))) == 0


def test_unknown_fund_and_date_before_the_fund(api):
    assert api.post("/transactions", json=body(scheme_code=999)).status_code == 404
    assert api.post("/transactions", json=body(on="2018-12-31")).status_code == 422


def test_selling_more_than_held_is_refused_and_changes_nothing(api, db):
    add(api)
    response = api.post("/transactions", json=body("SELL", "2020-01-01", None, "100.000001"))
    assert response.status_code == 409
    assert "only 100.000000 are held" in response.json()["detail"]
    assert db.scalar(select(func.count(Transactions.id))) == 1
    assert holding(db)[0] == 100


def test_editing_recalculates_the_holding(api, db):
    txn = add(api)
    response = api.put(f"/transactions/{txn['id']}", json=body(on="2020-01-01", amount="500"))
    assert (response.json()["nav"], response.json()["units"]) == ("20.000000", "25.000000")
    assert holding(db) == (25, 500, 20)


def test_moving_a_transaction_to_another_fund_updates_both(api, db, make_fund):
    make_fund(200, "Other")
    write_navs(200, {"2019-01-01": "50"})
    txn = add(api)
    api.put(f"/transactions/{txn['id']}", json=body(scheme_code=200))
    rows = db.execute(select(Holdings.scheme_code, Holdings.total_units).order_by(Holdings.scheme_code)).all()
    assert rows == [(100, 0), (200, 20)]


@pytest.mark.parametrize("change", ["delete", "shrink", "postpone"])
def test_a_buy_that_a_later_sale_needs_cannot_be_taken_away(api, db, change):
    txn = add(api)
    add(api, "SELL", "2020-01-01", None, "80")
    url = f"/transactions/{txn['id']}"
    if change == "delete":
        response = api.delete(url)
    else:
        response = api.put(url, json=body(amount="700") if change == "shrink" else body(on="2020-01-06"))
    assert response.status_code == 409
    assert "sale on 01 Jan 2020" in response.json()["detail"]
    assert holding(db)[0] == 20


def test_delete(api, db):
    txn = add(api)
    assert api.delete(f"/transactions/{txn['id']}").status_code == 204
    assert holding(db)[:2] == (0, 0)
    assert api.delete(f"/transactions/{txn['id']}").status_code == 404


def test_list_is_newest_first_with_paging_and_a_fund_filter(api, make_fund):
    make_fund(200, "Other")
    write_navs(200, {"2019-01-01": "50"})
    for on in ("2019-01-01", "2024-01-31", "2020-01-01"):
        add(api, on=on)
    add(api, scheme_code=200)
    page = api.get("/transactions", params={"scheme_code": 100, "limit": 2}).json()
    assert page["total"] == 3
    assert [t["txn_date"] for t in page["items"]] == ["2024-01-31", "2020-01-01"]
    rest = api.get("/transactions", params={"scheme_code": 100, "limit": 2, "offset": 2}).json()
    assert [t["txn_date"] for t in rest["items"]] == ["2019-01-01"]


def test_nav_preview(api):
    quote = api.get("/transactions/nav", params={"scheme_code": 100, "on": "2020-01-04"}).json()
    assert quote == {"nav": "25.000000", "nav_date": "2020-01-06"}


def test_users_never_see_or_touch_each_others_transactions(api, other_api):
    txn = add(api)
    url = f"/transactions/{txn['id']}"
    assert other_api.get("/transactions").json() == {"total": 0, "items": []}
    assert other_api.put(url, json=body()).status_code == 404
    assert other_api.delete(url).status_code == 404
    assert other_api.get("/portfolio/mutual-funds/100").status_code == 404
    assert rows(other_api, "/portfolio/holdings") == []
    assert api.get("/transactions").json()["total"] == 1


def test_two_sales_at_the_same_moment_cannot_spend_the_same_units(api, db):
    from concurrent.futures import ThreadPoolExecutor

    add(api)
    with ThreadPoolExecutor(4) as pool:
        sale = body("SELL", "2020-01-01", None, "60")
        statuses = list(pool.map(lambda _: api.post("/transactions", json=sale).status_code, range(4)))
    assert sorted(statuses) == [201, 409, 409, 409]
    assert holding(db)[0] == 40


# ---------- A price of your own ----------


def test_a_custom_price_replaces_the_nav(api, db):
    added = api.post("/transactions", json={**body(), "nav": "12.5"}).json()
    assert (added["nav"], added["units"], added["nav_is_custom"]) == ("12.500000", "80.000000", True)
    assert holding(db) == (D(80), D(1000), D("12.5"))


def test_a_custom_price_works_where_no_nav_exists(api):
    assert api.post("/transactions", json=body(on="2018-01-01")).status_code == 422
    added = api.post("/transactions", json={**body(on="2018-01-01"), "nav": "8"}).json()
    assert (added["nav_date"], added["units"]) == ("2018-01-01", "125.000000")


def test_leaving_the_price_out_later_goes_back_to_the_nav(api):
    added = api.post("/transactions", json={**body(), "nav": "12.5"}).json()
    changed = api.put(f"/transactions/{added['id']}", json=body()).json()
    assert (changed["nav"], changed["units"], changed["nav_is_custom"]) == ("10.000000", "100.000000", False)


@pytest.mark.parametrize("nav", ["0", "-5"])
def test_a_price_must_be_positive(api, nav):
    assert api.post("/transactions", json={**body(), "nav": nav}).status_code == 422


# ---------- What stops a change ----------


def test_only_another_transaction_is_in_the_way(api):
    bought = add(api, units="100")
    sale = body("SELL", on="2020-01-04", amount=None, units="100")
    refused = api.post("/transactions", json={**sale, "units": "500"})
    assert (refused.status_code, "in_the_way" in refused.json()) == (409, False)  # it was never saved
    sold = api.post("/transactions", json=sale).json()
    refused = api.put(f"/transactions/{sold['id']}", json={**sale, "units": "500"})
    assert (refused.status_code, "in_the_way" in refused.json()) == (409, False)  # the user is looking at it
    in_the_way = api.delete(f"/transactions/{bought['id']}").json()["in_the_way"]
    assert in_the_way == {"id": sold["id"], "kind": "funds", "on": "2020-01-04"}  # its own day, not that of its NAV
    listed = api.get("/transactions", params={"since": in_the_way["on"], "until": in_the_way["on"]}).json()
    assert [item["id"] for item in listed["items"]] == [sold["id"]]
