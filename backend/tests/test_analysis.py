"""The holdings analysis: what the user really owns, looking through the funds."""

from datetime import date

import pytest

from app.core.config import settings
from app.routers import logos
from app.services import analysis_service, fund_portfolio_service
from tests.helpers import TODAY, D, rows, weekday_navs, write_navs
from tests.test_fund_portfolios import buy, publish, share

SCHEMES = {
    "house/alpha": (
        "a1",
        [100],
        [
            share("HDFC", 60),
            share("TCS", 20, "IT", cap="Mid"),
            share("7.1% GOI 2034", 10, "Sovereign", "Debt", None),
            share("SBI CD", 5, "CRISIL A1+", "Money Market", None),
            share("HDFC Futures", 40, None, "Derivative", None),
        ],
    ),
    "house/beta": ("b1", [200], [share("HDFC", 80), share("NCD", 45, "CRISIL AAA", "Debt", None)]),
    "house/gamma": ("c1", [300], [share("HDFC", 90)]),
}


@pytest.fixture
def owned(api, db, make_fund, network):
    """Rs 1,000 in Alpha and Rs 500 in Beta, both worth what was paid. Nobody has Gamma."""
    for code, name in ((100, "Alpha Fund"), (200, "Beta Nifty 50 Index Fund - Direct Plan"), (300, "Gamma Fund")):
        make_fund(code, name, nav="10", category="Equity Scheme - Large Cap Fund")
        write_navs(code, weekday_navs(date(2021, 1, 1), TODAY))
    publish(network, SCHEMES)
    buy(api, 100, "1000")
    buy(api, 200, "500")
    fund_portfolio_service.refresh(db, others=5)


def analyse(api):
    response = api.get("/portfolio/analysis")
    assert response.status_code == 200, response.text
    return response.json()


def parts(result, group):
    return {item["name"]: (item["value"], item["count"]) for item in result[group]}


def test_funds_are_replaced_by_what_is_inside(api, owned):
    result = analyse(api)
    # Alpha lists 95 of 100, so 5 is cash. Beta lists 125 of 100, so its parts are scaled down.
    assert parts(result, "kinds") == {"Equity": ("1120.00", 2), "Debt": ("330.00", 3), "Cash": ("50.00", 1)}
    assert parts(result, "sizes") == {"Large": ("920.00", 1), "Mid": ("200.00", 1)}
    assert parts(result, "debt") == {
        "Company bonds": ("180.00", 1),
        "Government bonds": ("100.00", 1),
        "Money market": ("50.00", 1),
    }
    assert parts(result, "indexes") == {"Nifty 50": ("500.00", 1)}
    assert parts(result, "instruments") == {"Mutual funds": ("1500.00", 2)}
    assert (result["funds"], result["funds_known"], result["month"]) == (2, 2, "2023-12")
    assert result["credit"] == "Capital Friends"


def test_every_split_adds_up_to_the_portfolio(api, owned):
    api.post(
        "/investments",
        json={
            "type": "BANK_FD",
            "values": {"institution": "SBI", "amount": "700", "start_date": "2023-01-31", "maturity_date": "2025-01-31"}
            | {"rate": "7", "compounding": "4", "payout": "MATURITY"},
        },
    )
    result = analyse(api)
    for group in ("kinds", "instruments"):
        for figure in ("value", "invested"):
            assert sum(D(item[figure]) for item in result[group]) == pytest.approx(D(result[figure]), abs=D("0.05"))


def test_everything_inside_is_listed_largest_first(api, owned):
    [hdfc, tcs] = rows(api, "/portfolio/analysis/inside")
    assert (hdfc["name"], hdfc["value"], hdfc["funds"], hdfc["size"]) == ("HDFC", "920.00", 2, "Large")
    assert float(hdfc["share"]) == pytest.approx(920 / 1500, abs=1e-5)
    assert (tcs["name"], tcs["detail"], tcs["funds"], tcs["direct"]) == ("TCS", "IT", 1, False)
    assert [item["name"] for item in rows(api, "/portfolio/analysis/inside", group="debt")] == [
        "NCD",
        "7.1% GOI 2034",
        "SBI CD",
    ]
    assert [item["name"] for item in rows(api, "/portfolio/analysis/inside", group="other")] == ["Cash in funds"]
    assert [item["name"] for item in rows(api, "/portfolio/analysis/inside", size="Mid")] == ["TCS"]
    page = api.get("/portfolio/analysis/inside", params={"q": "banks hd", "limit": 1}).json()
    assert (page["total"], page["held"]) == (1, 2)


def test_who_holds_a_stock_highest_percentage_first(api, other_api, owned):
    result = api.get("/portfolio/analysis/inside/INEHDFC/funds").json()
    assert [(item["scheme_code"], item["weight"], item["yours"]) for item in result["items"]] == [
        (300, 90, None),
        (200, 80, "320.00"),
        (100, 60, "600.00"),
    ]
    assert [item["scheme_code"] for item in result["mine"]] == [200, 100]
    assert (result["total"], result["funds_checked"]) == (3, 3)
    other = other_api.get("/portfolio/analysis/inside/INEHDFC/funds").json()
    assert (other["total"], other["mine"]) == (3, [])
    second = api.get("/portfolio/analysis/inside/INEHDFC/funds", params={"offset": 1, "limit": 1}).json()
    assert [item["scheme_code"] for item in second["items"]] == [200]


def test_a_fund_that_is_not_known_yet_counts_by_its_kind(api, make_fund, network):
    publish(network, {})
    for code, name, category in (
        (1, "Some Liquid Fund", "Debt Scheme - Liquid Fund"),
        (2, "Some Gold ETF Fund of Fund", "Other Scheme - FoF Domestic"),
        (3, "Some Flexi Cap Fund", "Equity Scheme - Flexi Cap Fund"),
    ):
        make_fund(code, name, nav="10", category=category)
        write_navs(code, weekday_navs(date(2021, 1, 1), TODAY))
        buy(api, code, "100")
    result = analyse(api)
    assert parts(result, "kinds") == {
        "Debt": ("100.00", 1),
        "Gold, silver and metals": ("100.00", 1),
        "Equity": ("100.00", 1),
    }
    assert (result["funds"], result["funds_known"], result["month"]) == (3, 0, None)


def test_nothing_is_held(api):
    result = analyse(api)
    assert (result["value"], result["kinds"], result["indexes"]) == ("0.00", [], [])
    assert rows(api, "/portfolio/analysis/inside") == []


@pytest.mark.parametrize(
    ("name", "index"),
    [
        ("UTI Nifty 50 Index Fund - Direct Plan - Growth", "Nifty 50"),
        ("Axis NIFTY Bank ETF", "Nifty Bank"),
        ("Nippon India ETF Nifty 50 BeES", "Nifty 50"),
        ("Axis Nifty500 Value 50 ETF", "Nifty 500 Value 50"),
        ("DSP Nifty SDL Plus G-Sec Jun 2028 30:70 Index Fund", "Nifty SDL Plus G-Sec Jun 2028 30:70"),
        ("HDFC BSE Sensex Index Fund", "BSE Sensex"),
        ("Some Index Fund", "Another index"),
    ],
)
def test_the_index_is_read_from_the_name(name, index):
    assert analysis_service.index_of(name) == index


@pytest.mark.parametrize(
    ("written", "name"),
    [
        ("EQ - ICICI BANK LTD", "ICICI BANK LTD"),
        ("HDFC Bank Ltd.£", "HDFC Bank Ltd."),
        ("Tata Steel Ltd. (Covered Call) $$", "Tata Steel Ltd."),
        ("Asian Paints (India) Ltd.", "Asian Paints (India) Ltd."),
    ],
)
def test_a_company_loses_the_marks_of_its_fund_house(written, name):
    assert analysis_service._company_name(written) == name


def test_logos_need_a_client_id(api, monkeypatch):
    monkeypatch.setattr(settings, "BRANDFETCH_CLIENT_ID", "")
    assert api.get("/logos/source").json() == {"client_id": None}
    monkeypatch.setattr(settings, "BRANDFETCH_CLIENT_ID", "abc")
    assert api.get("/logos/source").json() == {"client_id": "abc"}


@pytest.mark.parametrize(
    "value, seen, warning",
    [
        ("", None, "is empty"),
        (' "1idExample0Client0Id" ', "1idExample0Client0Id", None),  # as copied, with quotes and spaces
        ("Zk3" * 20, "Zk3" * 20, "Is it the API key?"),
    ],
)
def test_the_log_says_why_there_are_no_logos(api, monkeypatch, caplog, value, seen, warning):
    monkeypatch.setattr(settings, "BRANDFETCH_CLIENT_ID", value)
    logos.check_client_id()
    assert api.get("/logos/source").json() == {"client_id": seen}
    said = [item.message for item in caplog.records if "BRANDFETCH" in item.message]
    assert len(said) == (warning is not None) and all(warning in item for item in said)
