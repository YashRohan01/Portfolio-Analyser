"""What each fund holds: filling it in from the source, and the insights worked out from it."""

from datetime import date

import pytest
from requests import ConnectionError
from sqlalchemy import func, select

from app.calculations import insights
from app.core.config import settings
from app.models import FundHoldings, FundPortfolioLinks, FundPortfolios
from app.services import fund_portfolio_service
from app.services.benchmark_service import BENCHMARKS
from tests.helpers import TODAY, rows, weekday_navs, write_navs

URL = settings.FUND_DATA_URL


def share(name, weight, industry="Banks", asset="Equity", cap="Large"):
    return {"name": name, "isin": f"INE{name}", "industry": industry, "asset": asset, "weight": weight, "cap": cap}


def publish(network, schemes):
    """Answer like the source does. `schemes` maps an id to (mark, codes, holdings)."""
    network.reset()
    network.get(f"{URL}/index.json", json={"lists": {"schemes": {"v": str(schemes)}}})
    network.get(
        f"{URL}/latest/schemes.json",
        json={"schemes": [{"id": key, "v": mark, "amfiCodes": codes} for key, (mark, codes, _) in schemes.items()]},
    )
    for key, (_, _codes, holdings) in schemes.items():
        network.get(
            f"{URL}/latest/{key}.json",
            json={
                "id": key,
                "name": key.split("/")[1].title(),
                "month": "2023-12",
                "assets": {"equityIndia": 90, "cash": 10},
                "marketCap": {"large": 60, "mid": 20, "small": 10, "others": 0},
                "holdings": holdings,
                "source": "https://example.com/file.xlsx",
            },
        )


def buy(api, code, amount="1000", on="2022-01-03"):
    details = {"scheme_code": code, "txn_type": "BUY", "txn_date": on, "amount": amount}
    assert api.post("/transactions", json=details).status_code == 201


@pytest.fixture
def funds(make_fund):
    for code in (100, 101, 200, 300):
        make_fund(code, f"Fund {code}", nav="10", category="Equity Scheme - Mid Cap Fund")
        write_navs(code, weekday_navs(date(2021, 1, 1), TODAY))


SCHEMES = {
    "house/alpha": ("a1", [100, 101], [share("HDFC", 60), share("TCS", 30, "IT"), share("CASH", 10, asset="Cash")]),
    "house/beta": ("b1", [200], [share("HDFC", 40), share("INFY", 50, "IT", cap="Mid")]),
    "house/gamma": ("c1", [300, 999], [share("ITC", 90, "FMCG")]),
}


def stored(db):
    db.expire_all()
    return set(db.scalars(select(FundPortfolios.source_id)))


# ---------- Filling in ----------


def test_funds_of_users_come_first_and_others_a_few_at_a_time(api, db, funds, network):
    publish(network, SCHEMES)
    network.remove("GET", f"{URL}/index.json")  # the source is down while the purchase is added
    network.get(f"{URL}/index.json", body=ConnectionError())
    buy(api, 200)
    assert stored(db) == set()

    publish(network, SCHEMES)
    assert fund_portfolio_service.refresh(db, others=0) == 1
    assert stored(db) == {"house/beta"}
    assert fund_portfolio_service.refresh(db, others=1) == 1
    assert fund_portfolio_service.refresh(db, others=5) == 1
    assert fund_portfolio_service.refresh(db, others=5) == 0
    assert len(stored(db)) == 3
    # Plans of one scheme share its holdings, and codes we don't know are left out
    assert dict(db.execute(select(FundPortfolioLinks.portfolio_id, func.count()).group_by("portfolio_id")).all())
    assert set(db.scalars(select(FundPortfolioLinks.scheme_code))) == {100, 101, 200, 300}


def test_a_newer_month_replaces_the_older_one(db, funds, network):
    publish(network, SCHEMES)
    fund_portfolio_service.refresh(db, others=5)
    newer = {**SCHEMES, "house/gamma": ("c2", [300], [share("ITC", 50, "FMCG"), share("HUL", 40, "FMCG")])}
    publish(network, newer)
    assert fund_portfolio_service.refresh(db, others=5) == 1
    link = db.get(FundPortfolioLinks, 300, populate_existing=True)
    names = db.scalars(select(FundHoldings.name).where(FundHoldings.portfolio_id == link.portfolio_id)).all()
    assert names == ["ITC", "HUL"]


def test_a_source_that_is_down_or_odd_does_no_harm(db, funds, network):
    publish(network, SCHEMES)
    network.replace("GET", f"{URL}/latest/house/alpha.json", body="not json")
    network.replace(
        "GET",
        f"{URL}/latest/house/beta.json",
        json={"name": "Beta", "month": "2023-12", "holdings": [{"weight": "x"}, {"name": "Fine", "weight": 5}]},
    )
    assert fund_portfolio_service.refresh(db, others=5) == 2
    assert stored(db) == {"house/beta", "house/gamma"}
    assert db.scalar(select(func.count(FundHoldings.id))) == 2


def test_adding_a_fund_fetches_what_it_holds(api, db, funds, network):
    publish(network, SCHEMES)
    buy(api, 100)
    assert stored(db) == {"house/alpha"}


def test_reading_what_a_fund_holds(api, client, funds, network):
    publish(network, SCHEMES)
    result = api.get("/mf/200/portfolio").json()
    assert [(item["name"], item["weight"], item["cap"]) for item in rows(api, "/mf/200/holdings")] == [
        ("INFY", 50, "Mid"),
        ("HDFC", 40, "Large"),
    ]
    assert (result["month"], result["credit"]) == ("2023-12", "Capital Friends")
    assert client.get("/mf/200/portfolio").status_code == 401
    assert api.get("/mf/12345/portfolio").status_code == 404


# ---------- Insights ----------


def read(api):
    response = api.get("/portfolio/insights")
    assert response.status_code == 200, response.text
    return response.json()


def test_insights_look_inside_the_funds(api, funds, network):
    publish(network, SCHEMES)
    buy(api, 100, "3000")
    buy(api, 200, "1000")
    found = read(api)
    assert (found["funds"], found["funds_known"], found["month"]) == (2, 2, "2023-12")
    # HDFC: 60% of 3000 + 40% of 1000 = 2200, out of 3600 in shares
    assert (found["companies"][0]["name"], found["companies"][0]["value"]) == ("HDFC", "2200.00")
    assert float(found["companies"][0]["share"]) == pytest.approx(2200 / 3600, abs=1e-5)
    assert [item["name"] for item in found["sectors"]] == ["Banks", "IT"]
    assert found["market_cap"]["large"] == pytest.approx(60 / 90)
    assert (found["overlap"]["first"], found["overlap"]["second"]) == ("Alpha", "Beta")
    assert found["overlap"]["share"] == pytest.approx(0.4)


def test_two_plans_of_one_scheme_do_not_overlap(api, funds, network):
    publish(network, SCHEMES)
    buy(api, 100)
    buy(api, 101)
    assert read(api)["overlap"] is None


def test_a_fund_that_trails_its_index_is_named(api, funds, network):
    publish(network, SCHEMES)
    write_navs(BENCHMARKS["MIDCAP150"].scheme_codes[0], weekday_navs(date(2021, 1, 1), TODAY, nav=10, step="0.01"))
    buy(api, 100)
    found = read(api)
    assert found["compared_funds"] == 1
    [fund] = found["lagging"]
    assert (fund["name"], fund["benchmark"]) == ("Fund 100", "Nifty Midcap 150")
    assert fund["yearly_return"] < fund["benchmark_return"]
    health = found["health"]
    parts = {part["name"]: part["score"] for part in health["parts"]}
    assert parts["Keeping up with the index"] == 0
    assert parts["Not relying on one investment"] == 0
    assert health["score"] == round(sum(parts.values()) / len(parts))


def test_a_flat_portfolio_has_low_risk_even_when_money_is_added(api, funds, network):
    publish(network, SCHEMES)
    buy(api, 100)
    buy(api, 100, "50000", on="2023-09-04")
    risk = read(api)["risk"]
    assert (risk["level"], risk["volatility"], risk["deepest_fall"]) == ("LOW", 0, 0)


def test_insights_without_holdings_or_history(api, funds, network):
    empty = read(api)
    assert (empty["health"], empty["risk"], empty["market_cap"], empty["funds"]) == (None, None, None, 0)
    buy(api, 100, on="2024-01-10")  # the source does not answer in this test
    found = read(api)
    assert (found["funds"], found["funds_known"], found["health"], found["risk"]) == (1, 0, None, None)


def test_the_formulas():
    assert insights.overlap({"a": 0.5, "b": 0.5}, {"a": 0.2, "c": 0.8}) == 0.2
    assert insights.effective_count([1, 1, 1, 1]) == 4
    assert insights.effective_count([]) == 0
    assert insights.weekly_returns([100, 210], [0, 100]) == [pytest.approx(10 / 200)]
    assert insights.deepest_fall([0.0] * 26 + [0.1, -0.5, 0.2]) == pytest.approx(0.5)
    assert insights.yearly_volatility([0.01] * 10) is None
    assert [insights.risk_level(value) for value in (0.01, 0.1, 0.2, 0.3)] == ["LOW", "MODERATE", "HIGH", "VERY_HIGH"]
    assert [insights.score_between(value, 0.8, 0.2) for value in (0.9, 0.5, 0.1)] == [0, 50, 100]
