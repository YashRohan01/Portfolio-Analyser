"""The pages of funds and stocks that anybody can look up, held or not."""

import re
from datetime import date, timedelta
from decimal import Decimal

import pytest
from dateutil.relativedelta import relativedelta

from app.calculations import market
from app.calculations.price_series import PriceSeries
from app.core.config import settings
from app.main import app
from app.services.rate_limiter import guest_limiter
from tests.helpers import TODAY, D, rows, weekday_navs, write_navs

ACME = "ACME.NS"


def series(points):
    return PriceSeries([(day, D(price)) for day, price in points])


def monthly_prices(returns, start=date(2020, 1, 31)):
    price, points = 100.0, [(start, 100.0)]
    for count, change in enumerate(returns, start=1):
        price *= 1 + change
        points.append((start + relativedelta(months=count), price))
    return series(points)


# ---------- Returns ----------


def test_changes_cover_only_the_periods_with_prices():
    prices = series([(date(2022, 1, 31), 50), (date(2023, 1, 31), 80), (date(2024, 1, 30), 99), (TODAY, 100)])
    found = {item.period: item for item in market.changes(prices)}
    assert list(found) == ["1D", "1M", "3M", "6M", "1Y", "ALL"]
    assert found["1D"].ratio == pytest.approx(100 / 99 - 1)
    assert found["1D"].yearly is None
    assert found["1Y"].ratio == found["1Y"].yearly == pytest.approx(0.25)
    assert found["ALL"].yearly == pytest.approx(2**0.5 - 1)
    assert market.changes(series([(TODAY, 1)])) == []


def test_graph_points_are_thinned_but_keep_the_extremes():
    points = [(date(2020, 1, 1) + timedelta(days=count), 100 + count % 7) for count in range(1500)]
    points[701] = (points[701][0], 1)
    points[903] = (points[903][0], 999)
    shown = market.points(series(points), limit=100)
    assert len(shown) <= 103
    assert (shown[0][0], shown[-1][0]) == (points[0][0], points[-1][0])
    assert {Decimal(1), Decimal(999)} <= {price for _, price in shown}
    inside = market.points(series(points), date(2020, 1, 5), date(2020, 1, 8))
    assert [day.day for day, _ in inside] == [5, 6, 7, 8]


# ---------- Risk ----------


def test_a_fund_that_doubles_every_move_of_the_index_has_a_beta_of_two():
    moves = [0.03, -0.02, 0.01, 0.04, -0.03, 0.02] * 6
    risk = market.risk(monthly_prices([2 * move for move in moves]), monthly_prices(moves))
    assert risk.months == 36
    assert risk.beta == pytest.approx(2)
    mean = sum(moves) / len(moves) * 12
    assert risk.alpha == pytest.approx(2 * mean - 0.065 - 2 * (mean - 0.065))
    assert risk.sharpe == pytest.approx((2 * mean - 0.065) / risk.volatility)


def test_risk_needs_two_years():
    assert market.risk(monthly_prices([0.01, -0.01] * 11)) is None
    short = market.risk(monthly_prices([0.01, -0.01] * 12))
    assert (short.months, short.beta) == (24, None)
    assert market.risk(PriceSeries([])) is None


def test_deepest_fall_is_from_a_high_to_the_next_low():
    risk = market.risk(monthly_prices([0.0] * 20 + [1.0, -0.5, 0.2, 0.1]))
    assert risk.deepest_fall == pytest.approx(0.5)


# ---------- What if ----------


def test_what_if_once_and_every_month():
    prices = series([(date(2023, 1, 31), 10), (date(2023, 7, 31), 20), (TODAY, 40)])
    once = market.what_if(prices, D(1000), 1, monthly=False)
    assert (once.invested, once.value, once.yearly) == (1000, 4000, pytest.approx(3))
    monthly = market.what_if(prices, D(1000), 1, monthly=True)
    # 1 purchase at 10, 6 at 20 (February to July), 5 at 40
    assert (monthly.invested, monthly.value) == (12000, 1000 * (4 + 6 * 2 + 5))
    assert market.what_if(prices, D(1000), 3, monthly=True) is None


# ---------- The page of a fund ----------

FACTS = (
    "Scheme_Code,Scheme_Name,Average_AUM_Cr,AAUM_Quarter,Scheme_Min_Amt,Launch_Date\n"
    '100,Alpha Flexi Cap Fund,"1,000.5",April - June 2026,Rs. 5000/- and in multiples of Re. 1/-,2013-05-01\n'
    "101,Alpha Flexi Cap Fund,500,April - June 2026,100,2013-05-01\n"
    "200,Beta Flexi Cap Fund,9000,April - June 2026,x,\n"
)
RATIOS = (
    "Scheme Name,Regular Plan - Total TER (%),Direct Plan - Total TER (%)\n"
    "Alpha Flexi Cap Fund,1.5,0.6\nBeta Flexi Cap Fund,1.9,\n"
)


@pytest.fixture
def funds(make_fund, network):
    make_fund(100, "Alpha Flexi Cap Fund - Direct Plan - Growth", nav="12")
    make_fund(101, "Alpha Flexi Cap Fund - Regular Plan - Growth", nav="11")
    make_fund(102, "Alpha Flexi Cap Fund - Direct Plan - IDCW", nav="9")
    make_fund(200, "Beta Flexi Cap Fund - Direct Plan - Growth", nav="20")
    make_fund(201, "Gamma Flexi Cap Fund - Direct Plan - Growth", nav="20")
    make_fund(300, "Old Flexi Cap Fund - Direct Plan - Growth", on=date(2015, 1, 1))
    make_fund(400, "Alpha Liquid Fund - Direct Plan - Growth", category="Debt Scheme - Liquid Fund")
    write_navs(100, weekday_navs(date(2020, 1, 1), TODAY, nav=10, step="0.01"))
    network.get(re.compile("https://api.mfapi.in/mf/.*"), json={"data": []})
    network.get(settings.FUND_FACTS_URL, body=FACTS)
    network.get(settings.EXPENSE_RATIO_URL, body=RATIOS)
    return network


def read(api, url, expected=200, **params):
    response = api.get(url, params=params)
    assert response.status_code == expected, response.text
    return response.json()


def test_fund_details_without_holding_it(api, funds):
    write_navs(147625, weekday_navs(date(2020, 1, 1), TODAY, nav=100, step="0.05"))  # tracks the Nifty 500
    found = read(api, "/mf/100/details")
    assert found["fund"]["scheme_name"].startswith("Alpha Flexi Cap")
    assert found["price_date"] == "2024-01-31"
    assert [item["period"] for item in found["changes"]] == ["1D", "1M", "3M", "6M", "1Y", "3Y", "ALL"]
    assert found["year_low"] < found["year_high"] == found["price"]
    assert found["risk"]["months"] == 36
    read(api, "/mf/999/details", 404)


def test_fund_prices_for_a_period(api, funds):
    whole = read(api, "/mf/100/prices")
    assert 200 < len(whole["points"]) <= 263
    january = read(api, "/mf/100/prices", since="2024-01-01")
    assert (january["points"][0]["date"], january["points"][-1]["date"]) == ("2024-01-01", "2024-01-31")
    assert january["change"] > 0 and january["yearly"] is None
    read(api, "/mf/100/prices", 422, since="2024-01-02", until="2024-01-01")


def test_fund_return_calculator(api, funds):
    found = read(api, "/mf/100/what-if", amount=1000, years=3)
    assert found["invested"] == "36000.00"
    assert D(found["value"]) > 36000
    assert "10 years ago" in read(api, "/mf/100/what-if", 422, amount=1000, years=10)["detail"]
    read(api, "/mf/100/what-if", 422, amount=0)


def test_fund_facts_add_up_all_plans_and_pick_the_right_expense_ratio(api, funds):
    assert read(api, "/mf/100/facts") == {
        "size_crore": 1500.5,
        "size_period": "April - June 2026",
        "minimum": 5000,
        "launched": "2013-05-01",
        "expense_ratio": 0.6,
    }
    assert read(api, "/mf/101/facts")["expense_ratio"] == 1.5
    assert set(read(api, "/mf/400/facts").values()) == {None}


def test_facts_stay_empty_when_the_sources_are_down(api, funds):
    funds.replace("GET", settings.FUND_FACTS_URL, status=500)
    funds.replace("GET", settings.EXPENSE_RATIO_URL, status=500)
    assert set(read(api, "/mf/100/facts").values()) == {None}
    assert read(api, "/mf/100/similar")["total"] == 2


def test_other_plans_and_similar_funds(api, funds):
    assert {item["scheme_code"] for item in rows(api, "/mf/100/plans")} == {101, 102}
    similar = rows(api, "/mf/100/similar")  # the largest first, no closed funds, no other plans
    assert [(item["scheme_code"], item["size_crore"]) for item in similar] == [(200, 9000), (201, None)]


# ---------- The page of a stock ----------


def years(**figures):
    names = {"revenue": "annualTotalRevenue", "profit": "annualNetIncome", "equity": "annualStockholdersEquity"}
    names |= {"debt": "annualTotalDebt", "shares": "annualOrdinarySharesNumber"}
    return {
        "timeseries": {
            "result": [
                {names[name]: [{"asOfDate": "2023-03-31", "currencyCode": "INR", "reportedValue": {"raw": value}}]}
                for name, value in figures.items()
            ]
        }
    }


@pytest.fixture
def stock(network):
    def stamp(day):
        return (day - date(1970, 1, 1)).days * 86400 + 5 * 3600

    days = [TODAY - timedelta(days=count) for count in range(1200, -1, -1)]
    split = {"date": stamp(date(2023, 9, 1)), "numerator": 2, "denominator": 1}
    paid = {"date": stamp(date(2023, 12, 1)), "amount": 5}
    result = {
        "meta": {
            "currency": "INR",
            "exchangeName": "NSI",
            "instrumentType": "EQUITY",
            "longName": "Acme Limited",
            "symbol": ACME,
        },
        "timestamp": [stamp(day) for day in days],
        "events": {"splits": {"1": split}, "dividends": {"1": paid}},
        "indicators": {"quote": [{"close": [100 + index / 12 for index in range(len(days))]}]},
    }
    network.get(re.compile(r".*/v8/finance/chart/ACME\.NS.*"), json={"chart": {"result": [result]}})
    network.get(re.compile(r".*/v8/finance/chart/NONE\.NS.*"), json={"chart": {"result": None}}, status=404)
    network.get(re.compile(r".*/v1/finance/search.*"), json={"quotes": []})
    figures = years(revenue=2000, profit=500, equity=2500, debt=250, shares=10)
    network.get(re.compile(r".*/ws/fundamentals-timeseries/.*"), json=figures)
    return network


def test_stock_details_without_holding_it(api, stock):
    found = read(api, f"/stocks/{ACME}/details")
    assert (found["stock"]["name"], found["stock"]["kind"]) == ("Acme Limited", "STOCK")
    assert found["price"] == "200.000000"
    assert found["dividend_yield"] == pytest.approx(5 / 200)
    assert found["dividends"] == [{"date": "2023-12-01", "price": 5.0}]
    assert [item["on"] for item in found["splits"]] == ["2023-09-01"]
    assert "NONE.NS" in read(api, "/stocks/NONE.NS/details", 404)["detail"]


def test_looking_at_a_stock_saves_nothing(api, stock, db):
    from app.models import Stocks

    read(api, f"/stocks/{ACME}/details")
    read(api, f"/stocks/{ACME}/prices", since="2023-01-01")
    assert db.query(Stocks).count() == 0


def test_fundamentals_count_shares_after_a_split(api, stock):
    found = read(api, f"/stocks/{ACME}/fundamentals")
    assert found["market_cap"] == 20 * 200  # 10 shares became 20
    assert found["price_to_earnings"] == 8
    assert found["price_to_book"] == pytest.approx(1.6)
    assert (found["return_on_equity"], found["debt_to_equity"]) == (0.2, 0.1)
    assert found["earnings_per_share"] == 25
    assert found["years"][0]["revenue"] == 2000


# ---------- Pages ----------


def test_no_list_ever_sends_more_than_thirty_rows(api, make_fund):
    for code in range(1, 41):
        make_fund(code, f"Many Fund {code:02}")
        write_navs(code, {"2023-01-02": "10", "2024-01-31": "20"})
        buy = {"scheme_code": code, "txn_type": "BUY", "txn_date": "2023-01-02", "amount": str(code * 100)}
        assert api.post("/transactions", json=buy).status_code == 201
    for url in ("/portfolio/holdings", "/transactions", "/mf/search"):
        page = read(api, url, q="many")
        assert (page["total"], len(page["items"])) == (40, 30), url
        assert api.get(url, params={"q": "many", "limit": 31}).status_code == 422
    second = read(api, "/portfolio/holdings", offset=30)
    assert len(second["items"]) == 10
    slices = read(api, "/portfolio/allocation")["holding"]
    assert len(slices) <= 31
    assert sum(D(item["share"]) for item in slices) == pytest.approx(1, abs=1e-4)


def test_holdings_are_filtered_and_sorted_on_the_server(api, make_fund):
    for code, name, category, amount in (
        (1, "Alpha Fund", "Equity Scheme - Flexi Cap Fund", "300"),
        (2, "Beta Fund", "Equity Scheme - Mid Cap Fund", "100"),
        (3, "Alpha Mid", "Equity Scheme - Mid Cap Fund", "200"),
    ):
        make_fund(code, name, category=category)
        write_navs(code, {"2023-01-02": "10", "2024-01-31": "20"})
        api.post(
            "/transactions", json={"scheme_code": code, "txn_type": "BUY", "txn_date": "2023-01-02", "amount": amount}
        )

    def names(**params):
        return [item["name"] for item in read(api, "/portfolio/holdings", **params)["items"]]

    assert names() == ["Alpha Fund", "Alpha Mid", "Beta Fund"]
    assert names(sort="invested", ascending=True) == ["Beta Fund", "Alpha Mid", "Alpha Fund"]
    assert names(q="alpha") == ["Alpha Fund", "Alpha Mid"]
    found = read(api, "/portfolio/holdings", category="Mid Cap Fund")
    assert (found["total"], found["held"], found["categories"]) == (2, 3, ["Flexi Cap Fund", "Mid Cap Fund"])


def test_upcoming_puts_sips_and_deposits_in_one_list(api, make_fund):
    make_fund(100, "Alpha Fund")
    write_navs(100, weekday_navs(date(2023, 12, 1), TODAY))
    plan = {"scheme_code": 100, "amount": "1000", "interval_count": 1, "interval_unit": "MONTH"}
    assert api.post("/sips", json={**plan, "start_date": "2024-01-02"}).status_code == 201
    values = {"institution": "SBI", "amount": "5000", "start_date": "2023-02-03", "maturity_date": "2024-03-03"}
    rd = {"type": "BANK_RD", "values": {**values, "rate": "7", "compounding": "4"}}
    assert api.post("/investments", json=rd).status_code == 201
    page = read(api, "/portfolio/upcoming")
    assert [(item["what"], item["on"]) for item in page["items"]] == [
        ("SIP", "2024-02-02"),
        ("INSTALMENT", "2024-02-03"),
        ("MATURITY", "2024-03-03"),
    ]
    assert (page["soon"], page["overdue"]) == (2, 0)


def test_everything_needs_a_login(client):
    paths = [path for path in app.openapi()["paths"] if path.startswith(("/mf", "/stocks", "/portfolio", "/invest"))]
    assert len(paths) > 30
    for path in paths:
        url = re.sub(r"\{.*?\}", "1", path)
        method = next(iter(app.openapi()["paths"][path]))
        guest_limiter.reset()  # there are more of them than a guest may ask for in a minute
        assert client.request(method.upper(), url).status_code == 401, path
