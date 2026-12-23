from datetime import date
from decimal import Decimal

from app.calculations.fund_plans import ListedFund, missing_variants
from app.core.config import settings
from app.services import fund_service


def names(response):
    assert response.status_code == 200
    return [fund["scheme_name"] for fund in response.json()["items"]]


def test_search_matches_words_in_any_order_and_case(api, make_fund):
    make_fund(1, "Alpha Small Cap Fund - Growth")
    make_fund(2, "Beta Small Cap Fund - Growth")
    assert names(api.get("/mf/search", params={"q": "small ALPHA"})) == ["Alpha Small Cap Fund - Growth"]


def test_search_leaves_out_closed_funds_unless_asked(api, make_fund):
    make_fund(1, "Alpha Closed Fund", nav=None, on=None)
    assert names(api.get("/mf/search", params={"q": "alpha"})) == []
    assert names(api.get("/mf/search", params={"q": "alpha", "include_inactive": True})) == ["Alpha Closed Fund"]


def test_search_treats_wildcards_as_plain_text(api, make_fund):
    make_fund(1, "Alpha Fund")
    make_fund(2, "Gold 100% Fund")
    assert names(api.get("/mf/search", params={"q": "%%"})) == []
    assert names(api.get("/mf/search", params={"q": "100%"})) == ["Gold 100% Fund"]
    assert names(api.get("/mf/search", params={"q": "__"})) == []


def test_search_limit_and_blank_queries(api, make_fund):
    for code in range(1, 6):
        make_fund(code, f"Alpha {code}")
    assert len(names(api.get("/mf/search", params={"q": "alpha", "limit": 3}))) == 3
    assert names(api.get("/mf/search", params={"q": "   "})) == []
    assert api.get("/mf/search", params={"q": "a"}).status_code == 422


def test_fund_details_keep_the_exact_nav(api, make_fund):
    make_fund(7, nav="10.067300")
    assert Decimal(api.get("/mf/7").json()["latest_nav"]) == Decimal("10.0673")
    assert api.get("/mf/8").status_code == 404


# ---------- Closest match first ----------


def test_the_closest_name_comes_first(api, make_fund):
    make_fund(1, "Motilal Oswal Large and Midcap Fund - Direct Plan - Growth")
    make_fund(2, "Motilal Oswal Midcap Fund - Regular Plan - Growth")
    make_fund(3, "Motilal Oswal Midcap Fund - Direct Plan - IDCW")
    make_fund(4, "Motilal Oswal Midcap Fund - Direct Plan - Growth")
    assert [fund["scheme_code"] for fund in api.get("/mf/search", params={"q": "motil midcap"}).json()["items"]] == [
        4,
        3,
        2,
        1,
    ]


def test_mid_cap_and_midcap_find_each_other(api, make_fund):
    make_fund(1, "Alpha Mid Cap Fund")
    make_fund(2, "Beta Midcap Fund")
    make_fund(3, "Gamma Mid-Cap Fund")
    for query in ("midcap", "mid cap", "Mid-Cap"):
        assert len(names(api.get("/mf/search", params={"q": query}))) == 3


def test_funds_without_a_recent_nav_come_last(api, make_fund):
    make_fund(1, "Alpha Fund", on=date(2020, 1, 1))
    make_fund(2, "Alpha Fund with a much longer name")
    assert names(api.get("/mf/search", params={"q": "alpha"}))[0] == "Alpha Fund with a much longer name"


# ---------- Plans that AMFI leaves out ----------


def listed(code, nav, plan="", option="", reinvest=False, name="Motilal Oswal Midcap Fund"):
    return ListedFund(code, name, plan, option, True, reinvest, Decimal(nav))


def test_missing_plans_are_worked_out_from_isins_and_navs():
    rows = [listed(127044, "49", reinvest=True), listed(127042, "120"), listed(127040, "47", reinvest=True)]
    assert missing_variants([*rows, listed(127039, "104")]) == {
        127042: "Direct Plan - Growth",
        127039: "Regular Plan - Growth",
        127044: "Direct Plan - IDCW",
        127040: "Regular Plan - IDCW",
    }


def test_the_plan_that_is_left_over():
    rows = [listed(1, "26", "Regular Plan", "Payout/Reinvestment", True), listed(2, "29", reinvest=True)]
    assert missing_variants(rows) == {2: "Direct Plan - IDCW"}


def test_nothing_is_guessed_without_evidence():
    assert missing_variants([listed(1, "10")]) == {}  # an ETF has one plan
    assert missing_variants([listed(1, "10"), listed(2, "10")]) == {}  # the same NAV
    assert missing_variants([listed(1, "10"), listed(2, "11"), listed(3, "12")]) == {}


def test_plan_names_are_stored_and_searchable(api, db, make_fund, network):
    make_fund(127042, "Motilal Oswal Midcap Fund")
    make_fund(127039, "Motilal Oswal Midcap Fund")
    network.get(
        settings.AMFI_NAV_URL,
        body="Scheme Code;ISIN;ISIN;Scheme Name;Plan;Option;Net Asset Value;Date\n\nMotilal Oswal Mutual Fund\n"
        "127042;INF247L01445;-;Motilal Oswal Midcap Fund;;;120.6960;22-Dec-2026\n"
        "127039;INF247L01411;-;Motilal Oswal Midcap Fund;;;104.2069;22-Dec-2026\n"
        "1;INF1;-;No NAV Fund;;;N.A.;22-Dec-2026\n",
    )
    assert fund_service.name_plans(db) == 2
    assert fund_service.name_plans(db) == 0
    [found] = api.get("/mf/search", params={"q": "midcap direct"}).json()["items"]
    assert (found["scheme_name"], found["plan_is_worked_out"]) == (
        "Motilal Oswal Midcap Fund - Direct Plan - Growth",
        True,
    )


def houses(api, text):
    return [item["name"] for item in api.get("/mf/houses", params={"q": text}).json()]


def test_a_fund_house_is_suggested_until_the_words_mean_a_fund(api, make_fund):
    make_fund(1, "Bandhan Small Cap Fund - Regular Plan - Growth", fund_house="Bandhan Mutual Fund")
    make_fund(2, "Bandhan Small Cap Fund - Direct Plan - Growth", fund_house="Bandhan Mutual Fund")
    make_fund(3, "Bandhan Arbitrage Fund - Direct Plan - Growth", fund_house="Bandhan Mutual Fund")
    make_fund(4, "Bandhan Closed Fund", nav=None, on=None, fund_house="Bandhan Mutual Fund")
    make_fund(5, "SBI Bandhan Fund", fund_house="SBI Mutual Fund")
    assert api.get("/mf/houses", params={"q": "band"}).json() == [{"name": "Bandhan Mutual Fund", "count": 3}]
    assert houses(api, "bandhan mutual fund") == houses(api, "Bandhan AMC") == ["Bandhan Mutual Fund"]
    assert houses(api, "bandhan sma") == houses(api, "mutual fund") == houses(api, "han") == []
    assert (
        names(api.get("/mf/search", params={"q": "bandhan sma"}))[0] == "Bandhan Small Cap Fund - Direct Plan - Growth"
    )


def test_everything_of_one_fund_house(api, make_fund):
    make_fund(1, "Bandhan Small Cap Fund - Regular Plan - Growth", fund_house="Bandhan Mutual Fund")
    make_fund(2, "Bandhan Small Cap Fund - Direct Plan - Growth", fund_house="Bandhan Mutual Fund")
    make_fund(3, "Bandhan Arbitrage Fund", fund_house="Bandhan Mutual Fund")
    make_fund(4, "SBI Bandhan Fund", fund_house="SBI Mutual Fund")
    house = {"house": "Bandhan Mutual Fund"}
    assert names(api.get("/mf/search", params=house)) == [
        "Bandhan Arbitrage Fund",
        "Bandhan Small Cap Fund - Direct Plan - Growth",
        "Bandhan Small Cap Fund - Regular Plan - Growth",
    ]
    assert names(api.get("/mf/search", params={**house, "q": "arbi"})) == ["Bandhan Arbitrage Fund"]
    assert api.get("/mf/search").status_code == 422
