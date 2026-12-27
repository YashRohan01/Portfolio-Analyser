"""The page of the mutual funds: only the funds, beside their index, and what they cost."""

import re
from datetime import date

import pytest

from app.core.config import settings
from app.services import fund_portfolio_service
from app.services.benchmark_service import BENCHMARKS
from tests.helpers import TODAY, D, weekday_navs, write_navs
from tests.test_fund_portfolios import buy, publish, share

SCHEMES = {
    "house/alpha": ("a1", [100, 101], [share("HDFC", 60), share("TCS", 20, "IT")]),
    "house/beta": ("b1", [200], [share("HDFC", 30), share("ITC", 50)]),
    "house/gamma": ("c1", [300], [share("SBI", 90)]),
}
RATIOS = "Scheme Name,Regular Plan - Total TER (%),Direct Plan - Total TER (%)\nAlpha Fund,2,1\nBeta Fund,1.5,0.5\n"


@pytest.fixture
def funds(db, make_fund, network):
    for code, name in ((100, "Alpha"), (200, "Beta"), (300, "Gamma")):
        make_fund(code, f"{name} Fund - Direct Plan - Growth", nav="10", category="Equity Scheme - Large Cap Fund")
        write_navs(code, weekday_navs(date(2021, 1, 1), TODAY))
    publish(network, SCHEMES)
    network.get(re.compile("https://api.mfapi.in/mf/.*"), json={"data": []})
    network.get(settings.EXPENSE_RATIO_URL, body=RATIOS)
    network.get(settings.FUND_FACTS_URL, body="Scheme_Code,Scheme_Name\n")
    fund_portfolio_service.refresh(db, others=5)
    return network


def read(api, url="/portfolio/fund-analysis"):
    response = api.get(url)
    assert response.status_code == 200, response.text
    return response.json()


def test_only_the_funds_are_looked_into(api, funds):
    buy(api, 100, "3000")
    buy(api, 200, "1000")
    deposit = {
        "institution": "SBI",
        "start_date": "2023-01-02",
        "amount": "9000",
        "rate": "7",
        "maturity_date": "2026-01-02",
    }
    assert api.post("/investments", json={"type": "BANK_FD", "values": deposit}).status_code == 201
    found = read(api)
    assert (found["inside"]["value"], found["insights"]["funds"]) == ("4000.00", 2)
    assert [item["name"] for item in found["inside"]["instruments"]] == ["Mutual funds"]
    assert [item["name"][:5] for item in found["funds"]] == ["Alpha", "Beta "]  # largest first


def test_each_fund_is_next_to_its_index(api, funds):
    write_navs(BENCHMARKS["NIFTY50"].scheme_codes[0], weekday_navs(date(2021, 1, 1), TODAY, nav=10, step="0.01"))
    buy(api, 100, "3000")
    buy(api, 200, "1000", on="2024-01-10")
    old, new = read(api)["funds"]
    assert (old["is_new"], old["benchmark"]) == (False, "Nifty 50")
    assert old["yearly_return"] < old["benchmark_return"]
    assert (new["is_new"], new["benchmark"], new["yearly_return"], new["benchmark_return"]) == (True, None, None, None)


def test_pairs_of_funds_with_something_in_common(api, funds):
    for code in (100, 200, 300):
        buy(api, code)
    [pair] = read(api)["overlaps"]  # nothing in Gamma is in another one
    assert {pair["first"], pair["second"]} == {"Alpha", "Beta"}
    assert pair["share"] == pytest.approx(0.3)


def test_the_cost_counts_the_funds_with_a_known_ratio(api, funds):
    for code, amount in ((100, "3000"), (200, "1000"), (300, "500")):
        buy(api, code, amount)
    found = read(api, "/portfolio/fund-analysis/costs")
    assert (found["fund_count"], len(found["funds"])) == (3, 2)
    assert D(found["yearly_cost"]) == 35  # 1% of 3000 and 0.5% of 1000
    assert found["expense_ratio"] == pytest.approx(0.875)


def test_costs_are_left_out_when_the_source_is_down(api, funds):
    funds.replace("GET", settings.EXPENSE_RATIO_URL, status=500)
    buy(api, 100)
    found = read(api, "/portfolio/fund-analysis/costs")
    assert (found["funds"], found["yearly_cost"], found["expense_ratio"]) == ([], None, None)


def test_without_funds(api, client):
    found = read(api)
    assert (found["funds"], found["overlaps"], found["inside"]["kinds"]) == ([], [], [])
    assert read(api, "/portfolio/fund-analysis/costs")["yearly_cost"] is None
    assert client.get("/portfolio/fund-analysis").status_code == 401
    assert client.get("/portfolio/fund-analysis/costs").status_code == 401
