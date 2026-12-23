"""Buying stocks at the opening, the close or another time, on Wednesday 31 January 2024.

ACME opens at 95 and closes at 100 until its 1:5 split on 15 January 2024. After it, it opens at 22 and closes
at 24. Yahoo has the prices during the day only since 8 January 2024 here, and they rise by 1 an hour.
"""

import json
from datetime import date, datetime, time

import pytest
from sqlalchemy import func, select

from app.clients import yahoo_client
from app.models import StockPrices, Stocks
from app.services import stock_price_service, trading_price_service
from tests.helpers import TODAY, D, rows
from tests.test_stock_sips import change, create, past, plan
from tests.test_stocks import ACME, SPLIT_DAY, chart, chart_url, stamp, trade, weekdays

FIRST_HOURS = date(2024, 1, 8)
CUSTOM = {"price_at": "CUSTOM", "price_time": "10:20"}


def hours(since=FIRST_HOURS, until=TODAY):
    """Each hour from 09:15 on, at 19, 20, 21… before the split and 22, 23, 24… after it."""
    found = [
        (stamp(day) + 3600 * n, start + n)
        for day, start in weekdays(since, until, before=19.0, after=22.0).items()
        for n in range(7)
    ]
    answer = chart({})
    answer["chart"]["result"][0] |= {
        "timestamp": [at for at, _ in found],
        "indicators": {"quote": [{"open": [price for _, price in found], "close": [price for _, price in found]}]},
    }
    return answer


@pytest.fixture(autouse=True)
def yahoo(network):
    whole = chart(
        weekdays(date(2023, 1, 2), TODAY),
        splits={SPLIT_DAY: (5, 1)},
        opens=weekdays(date(2023, 1, 2), TODAY, before=19.0, after=22.0),
    )

    def answer(request):
        interval = request.params["interval"]
        return 200, {}, json.dumps(whole if interval == "1d" else hours() if interval == "1h" else chart({}))

    network.add_callback("GET", chart_url(), callback=answer)
    return network


def quote(api, on, expected=200, **when):
    response = api.get("/stocks/quote", params={"symbol": ACME, "on": on, **when})
    assert response.status_code == expected, response.text
    return response.json()


def test_a_quote_at_each_time_of_the_day(api):
    assert quote(api, "2024-01-10")["price"] == "100.000000"
    opening = quote(api, "2024-01-10", price_at="OPEN")
    assert (opening["price"], opening["price_date"], opening["price_at"]) == ("95.000000", "2024-01-10", "OPEN")
    # 10:20 is nearest to 10:15, one hour after the opening. The price is in the shares before the split.
    custom = quote(api, "2024-01-10", **CUSTOM)
    assert (custom["price"], custom["price_at"]) == ("100.000000", "CUSTOM")
    assert quote(api, "2024-01-16", price_at="CUSTOM", price_time="14:10")["price"] == "27.000000"


def test_too_long_ago_the_nearer_end_of_the_day_is_used_and_said(api):
    morning = quote(api, "2023-11-10", **CUSTOM)
    assert (morning["price"], morning["price_at"]) == ("95.000000", "OPEN")
    evening = quote(api, "2023-11-10", price_at="CUSTOM", price_time="15:00")
    assert (evening["price"], evening["price_at"]) == ("100.000000", "CLOSE")


def test_a_day_without_an_opening_price_uses_the_close(api, db):
    quote(api, "2024-01-10", price_at="OPEN")
    db.query(StockPrices).filter(StockPrices.price_date == date(2024, 1, 10)).update({"open": None})
    db.commit()
    found = quote(api, "2024-01-10", price_at="OPEN")
    assert (found["price"], found["price_at"]) == ("100.000000", "CLOSE")


@pytest.mark.parametrize("when", [{"price_at": "CUSTOM"}, {"price_at": "CUSTOM", "price_time": "08:00"}])
def test_a_custom_time_is_needed_and_while_the_market_is_open(api, when):
    quote(api, "2024-01-10", 422, **when)
    assert api.post("/sips/preview", json=plan(**when)).status_code == 422


def test_today_has_a_price_as_soon_as_the_market_opens(api, monkeypatch):
    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return cls(2024, 1, 31, 11, 0, tzinfo=tz)

    monkeypatch.setattr(yahoo_client, "datetime", Clock)
    monkeypatch.setattr(trading_price_service, "datetime", Clock)
    for when, price, on in [
        ({"price_at": "OPEN"}, "22.000000", "2024-01-31"),
        (CUSTOM, "23.000000", "2024-01-31"),
        ({"price_at": "CLOSE"}, "24.000000", "2024-01-30"),
        ({"price_at": "CUSTOM", "price_time": "14:15"}, "27.000000", "2024-01-30"),  # still to come today
    ]:
        found = quote(api, "2024-01-31", **when)
        assert (found["price"], found["price_date"]) == (price, on)


def test_stocks_from_before_get_their_opening_prices_when_needed(api, db):
    trade(api)
    stock = db.scalar(select(Stocks))
    db.query(StockPrices).update({"open": None})
    stock.has_opens = False
    db.commit()
    assert quote(api, "2024-01-10", price_at="OPEN")["price"] == "95.000000"
    db.expire_all()
    assert stock.has_opens
    assert db.scalar(select(func.count()).where(StockPrices.open.is_(None))) == 0


def test_the_daily_update_fetches_them_too_and_never_loses_one(api, db):
    trade(api)
    stock = db.scalar(select(Stocks))
    db.query(StockPrices).filter(StockPrices.price_date < date(2024, 1, 1)).update({"open": None})
    stock.has_opens = False
    db.commit()
    stock_price_service.refresh_traded(db)
    assert db.scalar(select(func.count()).where(StockPrices.open.is_(None))) == 0


def test_a_sip_buys_at_the_opening_price(api):
    found = api.post("/sips/preview", json=plan(price_at="OPEN")).json()
    assert [item["nav"] for item in found["items"]] == ["95.000000"] * 3
    sip = create(api, price_at="OPEN")
    assert (sip["price_at"], sip["price_time"]) == ("OPEN", None)
    assert [item["price"] for item in rows(api, "/stocks/transactions")] == ["95.000000"] * 3


def test_a_sip_at_a_custom_time_says_where_it_had_to_guess(api):
    found = api.post("/sips/preview", json=plan(**CUSTOM)).json()
    assert [(item["nav"], item["note"]) for item in found["items"]] == [
        ("100.000000", None),
        ("95.000000", "No 10:20 price for this day, so it is the opening price"),
        ("95.000000", "No 10:20 price for this day, so it is the opening price"),
    ]
    assert create(api, **CUSTOM)["price_time"] == "10:20:00"


def test_a_new_time_prices_the_past_again_except_typed_prices(api):
    sip = create(api)
    change(api, sip, past(api, sip)["2023-11-10"], nav="97", units="7")
    change(api, sip, past(api, sip)["2023-12-10"], units="8")
    after = api.patch(f"/sips/{sip['id']}", json={"price_at": "OPEN"}).json()
    assert (after["price_at"], after["posted_count"]) == ("OPEN", 3)
    bought = past(api, sip)
    assert [(bought[day]["nav"], bought[day]["units"]) for day in ("2023-11-10", "2023-12-10", "2024-01-10")] == [
        ("97.000000", "7.000000"),
        ("95.000000", "8.000000"),
        ("95.000000", "11.000000"),  # 1,040 at 95
    ]


def test_a_new_time_is_refused_when_yahoo_does_not_answer(api, network):
    sip = create(api)
    network.reset()
    network.get(chart_url(), status=500)
    response = api.patch(f"/sips/{sip['id']}", json=CUSTOM)
    assert response.status_code == 503
    assert api.get(f"/sips/{sip['id']}").json()["posted_count"] == 3


def test_a_fund_has_no_time(api, make_fund):
    make_fund(100)
    fund = plan(symbol=None, scheme_code=100, price_at="OPEN", start_date="2024-02-10")
    sip = api.post("/sips", json=fund).json()
    assert sip["price_at"] == "CLOSE"
    assert api.patch(f"/sips/{sip['id']}", json={"price_at": "OPEN"}).status_code == 422


def test_quarter_hours_win_over_hours(network):
    def answer(request):
        day = chart({})
        quarter = request.params["interval"] == "15m"
        day["chart"]["result"][0] |= {
            "timestamp": [stamp(TODAY), stamp(TODAY) + (900 if quarter else 3600)],
            "indicators": {"quote": [{"open": [22.0, 22.4 if quarter else 23.0]}]},
        }
        return 200, {}, json.dumps(day)

    network.add_callback("GET", chart_url("QUARTER.NS"), callback=answer)
    assert yahoo_client.during_the_day("QUARTER.NS") == {TODAY: [(time(9, 15), D("22.0")), (time(9, 30), D("22.4"))]}
