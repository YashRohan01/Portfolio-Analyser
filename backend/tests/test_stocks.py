"""Stocks and ETFs, on Wednesday 31 January 2024.

ACME closes at 100 until its 1:5 split on 15 January 2024, and at 24 after it. Yahoo writes the older
closes as 20, because it converts them to today's shares.
"""

import re
from datetime import UTC, date, datetime, timedelta

import pytest
from sqlalchemy import func, select

from app.clients import yahoo_client
from app.models import StockEvents, StockPrices, Stocks
from app.services import stock_price_service
from tests.helpers import TODAY, D, rows, write_navs

ACME = "ACME.NS"
SPLIT_DAY = date(2024, 1, 15)


def stamp(day: date) -> int:
    """09:15 in India, as Yahoo stamps a trading day."""
    return int(datetime(day.year, day.month, day.day, 3, 45, tzinfo=UTC).timestamp())


def chart(closes, splits=None, dividends=None, opens=None, **meta):
    days = sorted(closes)
    return {
        "chart": {
            "result": [
                {
                    "meta": {
                        "currency": "INR",
                        "exchangeName": "NSI",
                        "instrumentType": "EQUITY",
                        "longName": "Acme Limited",
                        **meta,
                    },
                    "timestamp": [stamp(day) for day in days],
                    "indicators": {
                        "quote": [
                            {"close": [closes[day] for day in days], "open": [(opens or {}).get(day) for day in days]}
                        ]
                    },
                    "events": {
                        "splits": {
                            str(stamp(day)): {"date": stamp(day), "numerator": new, "denominator": old}
                            for day, (new, old) in (splits or {}).items()
                        },
                        "dividends": {
                            str(stamp(day)): {"date": stamp(day), "amount": amount}
                            for day, amount in (dividends or {}).items()
                        },
                    },
                }
            ]
        }
    }


def weekdays(start, end, before=20.0, after=24.0, change=SPLIT_DAY):
    days = (start + timedelta(days=n) for n in range((end - start).days + 1))
    return {day: (before if day < change else after) for day in days if day.weekday() < 5}


def chart_url(symbol=ACME):
    return re.compile(rf"https://query1\.finance\.yahoo\.com/v8/finance/chart/{re.escape(symbol)}.*")


SEARCH = re.compile(r"https://query1\.finance\.yahoo\.com/v1/finance/search.*")


@pytest.fixture(autouse=True)
def yahoo(network):
    network.get(
        chart_url(),
        json=chart(
            weekdays(date(2023, 1, 2), TODAY),
            splits={SPLIT_DAY: (5, 1)},
            dividends={date(2023, 6, 1): 2.0, date(2024, 1, 25): 1.5},
        ),
    )
    network.get(
        SEARCH,
        json={
            "quotes": [
                {
                    "symbol": ACME,
                    "longname": "Acme Limited",
                    "exchange": "NSI",
                    "quoteType": "EQUITY",
                    "sectorDisp": "Industrials",
                },
                {"symbol": "ACME.BO", "shortname": "ACME", "exchange": "BSE", "quoteType": "EQUITY"},
                {"symbol": "ACMEETF.NS", "shortname": "Acme ETF", "exchange": "NSI", "quoteType": "ETF"},
                {"symbol": "ACME", "shortname": "Acme Inc", "exchange": "NYQ", "quoteType": "EQUITY"},
                {"symbol": "ACME-F", "shortname": "Acme future", "exchange": "NSI", "quoteType": "FUTURE"},
            ]
        },
    )
    return network


def trade(api, status=201, **changes):
    body = {
        "symbol": ACME,
        "txn_type": "BUY",
        "trade_date": "2023-03-01",
        "quantity": 10,
        "price": "100",
        "charges": "0",
        **changes,
    }
    response = api.post("/stocks/transactions", json=body)
    assert response.status_code == status, response.text
    return response.json()


def detail(api, symbol=ACME):
    response = api.get(f"/portfolio/stocks/{symbol}")
    assert response.status_code == 200, response.text
    return response.json()


# ---------- Search and quotes ----------


def test_search_only_offers_shares_and_etfs_in_india(api):
    found = api.get("/stocks/search", params={"q": "acme"}).json()
    assert [(item["symbol"], item["exchange"], item["kind"]) for item in found] == [
        (ACME, "NSE", "STOCK"),
        ("ACME.BO", "BSE", "STOCK"),
        ("ACMEETF.NS", "NSE", "ETF"),
    ]
    assert found[0]["sector"] == "Industrials"


def test_quote_is_in_the_shares_of_that_day(api):
    before = api.get("/stocks/quote", params={"symbol": ACME, "on": "2023-03-01"}).json()
    assert before == {"price": "100.000000", "price_date": "2023-03-01", "price_at": "CLOSE"}
    after = api.get("/stocks/quote", params={"symbol": ACME, "on": "2024-01-16"}).json()
    assert after["price"] == "24.000000"


def test_quote_on_a_weekend_uses_the_friday(api):
    quote = api.get("/stocks/quote", params={"symbol": ACME, "on": "2023-03-05"}).json()
    assert quote["price_date"] == "2023-03-03"


def test_quote_before_the_listing(api):
    response = api.get("/stocks/quote", params={"symbol": ACME, "on": "2020-01-01"})
    assert response.status_code == 422
    assert "02 Jan 2023" in response.json()["detail"]


@pytest.mark.parametrize("symbol", ["ACME", "ACME.L", "../x.NS", "A B.NS", ""])
def test_symbols_from_elsewhere_are_refused_without_asking_yahoo(api, network, symbol):
    assert api.get("/stocks/quote", params={"symbol": symbol, "on": "2023-03-01"}).status_code == 422
    assert len(network.calls) == 0


@pytest.mark.parametrize("symbol", ["M&M.NS", "BAJAJ-AUTO.NS", "500325.BO", "acme.ns"])
def test_symbols_with_unusual_characters_work(api, network, symbol):
    network.get(re.compile(r".*/chart/(M%26M|BAJAJ-AUTO|500325)\..*"), json=chart({date(2023, 3, 1): 50.0}))
    assert api.get("/stocks/quote", params={"symbol": symbol, "on": "2023-03-01"}).status_code == 200


def test_unknown_or_foreign_shares(api, network):
    network.get(chart_url("GONE.NS"), status=404)
    network.get(chart_url("EURO.NS"), json=chart({date(2023, 3, 1): 50.0}, currency="EUR"))
    network.get(chart_url("EMPTY.NS"), json={"chart": {"result": None}})
    for symbol in ("GONE.NS", "EURO.NS", "EMPTY.NS"):
        trade(api, 404, symbol=symbol)


def test_yahoo_being_down_is_explained(api, network):
    network.get(chart_url("DOWN.NS"), status=500)
    assert "Yahoo" in trade(api, 503, symbol="DOWN.NS")["detail"]
    network.replace("GET", SEARCH, body="not json")
    assert api.get("/stocks/search", params={"q": "acme"}).status_code == 503


def test_a_stock_still_works_when_its_sector_cannot_be_found(api, db, network):
    network.replace("GET", SEARCH, status=429)
    trade(api)
    assert db.scalar(select(Stocks.sector)) is None


# ---------- What Yahoo sends ----------


@pytest.fixture
def clock(monkeypatch):
    """The time in India on 31 January 2024: after trading, unless a test sets another hour."""

    class Clock(datetime):
        hour_now = 17

        @classmethod
        def now(cls, tz=None):
            return cls(2024, 1, 31, cls.hour_now, tzinfo=tz)

    monkeypatch.setattr(yahoo_client, "datetime", Clock)
    return Clock


def test_todays_price_is_left_out_while_the_market_is_open(network, clock):
    clock.hour_now = 11
    assert max(yahoo_client.history(ACME).closes) == date(2024, 1, 30)
    clock.hour_now = 17
    assert max(yahoo_client.history(ACME).closes) == TODAY


def test_gaps_and_float_noise(network):
    closes = {date(2023, 3, 1): 1234.5999755859375, date(2023, 3, 2): None, date(2023, 3, 3): 0}
    network.get(chart_url("NOISE.NS"), json=chart(closes))
    assert yahoo_client.history("NOISE.NS").closes == {date(2023, 3, 1): D("1234.6")}


def test_recent_days_without_a_close_get_their_last_traded_price(network, clock):
    monday, tuesday = date(2024, 1, 29), date(2024, 1, 30)
    network.get(chart_url("GAP.NS"), json=chart({monday: 14.55, tuesday: None, TODAY: None}))
    hourly = chart({})
    hours = [(monday, 14.6), (tuesday, 14.2), (tuesday, 14.37), (tuesday, None), (TODAY, 14.01)]
    hourly["chart"]["result"][0] |= {
        "timestamp": [stamp(day) + 3600 * n for n, (day, _) in enumerate(hours)],
        "indicators": {"quote": [{"close": [close for _, close in hours]}]},
    }
    network.get(chart_url("GAP.NS"), json=hourly)
    closes = yahoo_client.history("GAP.NS").closes
    assert closes == {monday: D("14.55"), tuesday: D("14.37"), TODAY: D("14.01")}
    assert "interval=1h" in network.calls[-1].request.url


def test_a_gap_stays_when_the_hourly_prices_cannot_be_read(network, clock):
    network.get(chart_url("GAP.NS"), json=chart({date(2024, 1, 30): 14.55, TODAY: None}))
    network.get(chart_url("GAP.NS"), status=500)
    assert yahoo_client.history("GAP.NS").closes == {date(2024, 1, 30): D("14.55")}
    assert "interval=1h" in network.calls[-1].request.url


def test_the_official_close_replaces_the_last_traded_price(api, db, network):
    trade(api)
    stock = db.scalar(select(Stocks))
    for close in (24.1, 24.2):
        network.replace("GET", chart_url(), json=chart({TODAY: close}))
        stock_price_service.refresh(db, stock)
    assert db.scalar(select(StockPrices.close).where(StockPrices.price_date == TODAY)) == D("24.2")


# ---------- Trades and holdings ----------


def test_charges_are_part_of_the_cost(api):
    bought = trade(api, charges="50")
    assert bought["amount"] == "1050.00"
    sold = trade(api, txn_type="SELL", trade_date="2023-04-03", quantity=4, price="150", charges="10")
    assert sold["amount"] == "590.00"
    holding = detail(api)
    assert holding["realised_gain"] == "170.00"  # 590 - 4 x 105
    assert holding["invested"] == "630.00"


def test_a_split_changes_the_share_count_but_not_the_cost(api):
    trade(api)
    holding = detail(api)
    assert (holding["units"], holding["average_cost"], holding["invested"]) == ("50.000000", "20.000000", "1000.00")
    assert (holding["price"], holding["value"]) == ("24.000000", "1200.00")


def test_a_purchase_on_the_day_of_the_split_is_already_in_new_shares(api):
    trade(api, trade_date="2024-01-15", quantity=10, price="24")
    holding = detail(api)
    assert (holding["units"], holding["average_cost"]) == ("10.000000", "24.000000")


def test_old_and_new_shares_can_be_sold_together(api):
    trade(api)
    trade(api, trade_date="2024-01-16", quantity=10, price="24")
    trade(api, txn_type="SELL", trade_date="2024-01-30", quantity=55, price="26")
    [sale] = rows(api, f"/portfolio/stocks/{ACME}/sales")
    assert [(part["units"], part["buy_price"]) for part in sale["parts"]] == [
        ("5.000000", "24.000000"),
        ("50.000000", "20.000000"),
    ]
    assert detail(api)["units"] == "5.000000"


def test_dividends_go_to_shares_held_before_the_ex_date(api):
    trade(api)
    trade(api, txn_type="SELL", trade_date="2024-01-25", quantity=50, price="24")  # sold on the ex-date: still paid
    trade(api, trade_date="2024-01-25", quantity=100, price="24")  # bought on the ex-date: not paid
    holding = detail(api)
    assert [(item["on"], item["amount"]) for item in rows(api, f"/portfolio/stocks/{ACME}/dividends")] == [
        ("2024-01-25", "75.00"),
        ("2023-06-01", "100.00"),
    ]
    assert holding["dividend_total"] == "175.00"


def test_what_can_be_sold_is_found_by_symbol_or_name(api):
    trade(api)
    name = detail(api)["name"]

    def owned(q):
        return [item["ref"] for item in rows(api, "/portfolio/holdings", asset_type="STOCK", state="open", q=q)]

    assert owned("") == owned(ACME[:4]) == owned(name.lower()) == [ACME]
    assert owned("nothing like it") == []


def test_selling_more_than_held_is_refused(api):
    trade(api)
    error = trade(api, 409, txn_type="SELL", trade_date="2023-04-03", quantity=11)
    assert "sells 55 shares, but only 50 are held" in error["detail"]
    trade(api, 409, txn_type="SELL", trade_date="2023-02-01", quantity=1)
    assert api.get("/stocks/transactions").json()["total"] == 1


def test_change_and_delete(api):
    bought = trade(api)
    trade(api, txn_type="SELL", trade_date="2023-04-03", quantity=10, price="110")
    url = f"/stocks/transactions/{bought['id']}"
    body = {"symbol": ACME, "txn_type": "BUY", "trade_date": "2023-03-01", "quantity": 5, "price": "100"}
    assert api.put(url, json=body).status_code == 409
    assert api.delete(url).status_code == 409
    assert api.put(url, json={**body, "quantity": 20}).json()["amount"] == "2000.00"
    assert detail(api)["units"] == "50.000000"


def test_moving_a_trade_to_another_stock_checks_both(api, network):
    network.get(chart_url("OTHER.BO"), json=chart({date(2023, 1, 2): 10.0}, exchangeName="BSE"))
    bought = trade(api)
    trade(api, txn_type="SELL", trade_date="2023-04-03", quantity=1)
    body = {"symbol": "OTHER.BO", "txn_type": "BUY", "trade_date": "2023-03-01", "quantity": 5, "price": "10"}
    assert api.put(f"/stocks/transactions/{bought['id']}", json=body).status_code == 409


@pytest.mark.parametrize(
    "change",
    [
        {"quantity": 0},
        {"quantity": 1.5},
        {"price": "0"},
        {"charges": "-1"},
        {"trade_date": "2024-02-01"},
        {"txn_type": "GIFT"},
        {"txn_type": "SELL", "charges": "1000"},
    ],
    ids=["none", "part of a share", "free", "negative charges", "future", "type", "charges eat the sale"],
)
def test_impossible_trades_are_refused(api, change):
    trade(api, 422, **change)


def test_list_filters_and_pages(api, network):
    network.get(chart_url("OTHER.BO"), json=chart({date(2023, 1, 2): 10.0}, exchangeName="BSE"))
    trade(api)
    trade(api, symbol="OTHER.BO", trade_date="2023-05-02")
    assert [item["symbol"] for item in api.get("/stocks/transactions").json()["items"]] == ["OTHER.BO", ACME]
    page = api.get("/stocks/transactions", params={"symbol": ACME, "limit": 1}).json()
    assert (page["total"], page["items"][0]["symbol"]) == (1, ACME)


def test_users_never_see_or_touch_each_others_trades(api, other_api):
    mine = trade(api)
    url = f"/stocks/transactions/{mine['id']}"
    body = {"symbol": ACME, "txn_type": "BUY", "trade_date": "2023-03-01", "quantity": 1, "price": "1"}
    assert other_api.get("/stocks/transactions").json()["total"] == 0
    assert other_api.put(url, json=body).status_code == 404
    assert other_api.delete(url).status_code == 404
    assert other_api.get(f"/portfolio/stocks/{ACME}").status_code == 404
    assert rows(other_api, "/portfolio/holdings") == []


# ---------- Keeping prices up to date ----------


def test_yahoo_is_asked_once_per_stock(api, other_api, network):
    trade(api)
    asked = len(network.calls)
    trade(other_api)
    detail(api)
    assert len(network.calls) == asked


def test_refresh_adds_new_days_only(api, db, network):
    trade(api)
    stock = db.scalar(select(Stocks))
    count = db.scalar(select(func.count()).select_from(StockPrices))
    network.replace("GET", chart_url(), json=chart({TODAY: 24.0, date(2024, 2, 1): 25.0}))
    assert stock_price_service.refresh(db, stock) is True
    assert stock_price_service.refresh(db, stock) is False
    assert db.scalar(select(func.count()).select_from(StockPrices)) == count + 1


def test_a_new_split_rewrites_the_older_prices(api, db, network, set_today):
    trade(api)
    new_split = date(2024, 2, 1)
    halved = {day: close / 2 for day, close in weekdays(date(2023, 1, 2), TODAY).items()} | {new_split: 12.0}
    network.replace(
        "GET",
        chart_url(),
        json=chart(halved, splits={SPLIT_DAY: (5, 1), new_split: (2, 1)}, dividends={date(2023, 6, 1): 1.0}),
    )
    assert stock_price_service.refresh_traded(db) == 1
    set_today(new_split)
    holding = detail(api)
    assert (holding["units"], holding["value"], holding["invested"]) == ("100.000000", "1200.00", "1000.00")
    assert holding["dividend_total"] == "100.00"  # the same money, spread over twice the shares
    assert db.scalar(select(func.min(StockPrices.close))) == 10


def test_corrected_prices_are_noticed_without_a_split(api, db, network):
    trade(api)
    network.replace("GET", chart_url(), json=chart(weekdays(date(2023, 1, 2), TODAY, before=30.0, after=36.0)))
    stock_price_service.refresh_traded(db)
    assert db.scalar(select(func.min(StockPrices.close))) == 30
    assert db.scalar(select(func.count()).select_from(StockEvents)) == 0


def test_one_failing_stock_does_not_stop_the_others(api, db, network):
    network.get(chart_url("OTHER.BO"), json=chart({date(2023, 1, 2): 10.0}, exchangeName="BSE"))
    trade(api, symbol="OTHER.BO")
    trade(api)
    network.replace("GET", chart_url("OTHER.BO"), status=500)
    network.replace("GET", chart_url(), json=chart({TODAY: 24.0, date(2024, 2, 1): 25.0}))
    assert stock_price_service.refresh_traded(db) == 1


def test_a_delisted_stock_keeps_its_last_prices(api, db, network):
    trade(api)
    network.replace("GET", chart_url(), status=404)
    assert stock_price_service.refresh_traded(db) == 0
    assert detail(api)["value"] == "1200.00"


# ---------- Merged with the rest of the portfolio ----------


def test_stocks_and_funds_add_up(api, make_fund):
    make_fund(100, "Alpha Fund", nav="30")
    write_navs(100, {"2023-03-01": "10", "2024-01-31": "30"})
    buy = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2023-03-01", "amount": "1000"}
    assert api.post("/transactions", json=buy).status_code == 201
    trade(api)
    summary = api.get("/portfolio/summary").json()
    assert (summary["total"]["value"], summary["total"]["invested"]) == ("4200.00", "2000.00")
    assert summary["by_asset_type"]["STOCK"]["income"] == "175.00"  # 50 x 2 + 50 x 1.5
    assert summary["by_asset_type"]["MUTUAL_FUND"]["value"] == "3000.00"
    split = api.get("/portfolio/allocation").json()["asset_type"]
    assert [item["name"] for item in split] == ["MUTUAL_FUND", "STOCK"]
    only_stocks = rows(api, "/portfolio/holdings", asset_type="STOCK")
    assert [(item["ref"], item["category"]) for item in only_stocks] == [(ACME, "Industrials")]


def test_graph_does_not_jump_at_a_split(api):
    trade(api)
    write_navs(120716, {"2023-03-01": "100", "2024-01-31": "110"})
    result = api.get("/portfolio/timeline", params={"asset_type": "STOCK", "ref": ACME, "benchmark": "NIFTY50"}).json()
    values = [point["value"] for point in result["points"]]
    assert (values[0], values[-1]) == (1000, 1200)
    assert set(values) == {1000, 1200}
    assert result["benchmarks"][0]["available"] is True


def test_etfs_have_their_own_category(api, network):
    network.get(chart_url("ACMEETF.NS"), json=chart({date(2023, 1, 2): 10.0}, instrumentType="ETF"))
    trade(api, symbol="ACMEETF.NS")
    assert rows(api, "/portfolio/holdings")[0]["category"] == "ETFs"


@pytest.mark.parametrize(
    ("name", "kind"),
    [
        ("Nippon India ETF Nifty 50 BeES", "ETF"),
        ("BHARAT 22 ETF", "ETF"),
        ("NIPPON INDIA GOLD BEES", "ETF"),
        ("Bees Farming Limited", "STOCK"),
        ("Netfield Limited", "STOCK"),
    ],
)
def test_etfs_are_recognised_by_name_because_yahoo_calls_them_shares(network, name, kind):
    network.upsert("GET", chart_url(), json=chart({date(2024, 1, 2): 10.0}, longName=name))
    assert yahoo_client.history(ACME).listing.kind == kind
