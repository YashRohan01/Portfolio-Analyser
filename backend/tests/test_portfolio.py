"""Portfolio numbers, checked against a small example worked out by hand.

Fund 100: 100 units bought at 10, 40 of them sold at 20, worth 30 today.
Fund 200: 20 units bought at 50, worth 40 today.
"""

import pytest

from app.services import benchmark_service
from app.services.benchmark_service import BENCHMARKS
from tests.helpers import rows, write_navs


@pytest.fixture
def two_funds(api, make_fund):
    make_fund(100, "Alpha Fund", nav="30")
    make_fund(200, "Beta Fund", nav="40", category="Debt Scheme", fund_house="Beta House")
    write_navs(100, {"2019-01-31": "10", "2021-01-29": "20", "2024-01-31": "30"})
    write_navs(200, {"2019-01-31": "50", "2024-01-31": "40"})
    for scheme, kind, on, amount, units in [
        (100, "BUY", "2019-01-31", "1000", None),
        (100, "SELL", "2021-01-29", None, "40"),
        (200, "BUY", "2019-01-31", "1000", None),
    ]:
        details = {"scheme_code": scheme, "txn_type": kind, "txn_date": on, "amount": amount, "units": units}
        assert api.post("/transactions", json=details).status_code == 201


def get(api, path, **params):
    response = api.get(f"/portfolio/{path}", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def test_summary(api, two_funds):
    total = get(api, "summary")["total"]
    assert total["invested"] == "1600.00"  # 600 left in Alpha + 1000 in Beta
    assert total["value"] == "2600.00"  # 60 x 30 + 20 x 40
    assert total["unrealised_gain"] == "1000.00"
    assert total["realised_gain"] == "400.00"  # 40 x (20 - 10)
    assert total["total_gain"] == "1400.00"
    assert total["gain_ratio"] == "0.700000"  # of the 2000 put in
    assert 0.12 < total["yearly_return"] < 0.14


def test_holdings_are_sorted_by_value_and_shares_add_up(api, two_funds):
    alpha, beta = rows(api, "/portfolio/holdings")
    assert beta["category"] == "Debt Scheme"
    assert (alpha["name"], alpha["value"], alpha["total_gain"]) == ("Alpha Fund", "1800.00", "1600.00")
    assert (beta["name"], beta["value"], beta["total_gain"]) == ("Beta Fund", "800.00", "-200.00")
    assert float(alpha["share"]) + float(beta["share"]) == pytest.approx(1)


def test_what_was_bought_and_sold_of_a_fund_adds_up_to_its_gain(api, two_funds):
    alpha, beta = rows(api, "/portfolio/holdings")
    assert {key: float(value) for key, value in alpha["traded"].items()} == {
        "units_bought": 100,
        "bought": 1000,
        "units_sold": 40,
        "sold": 800,
    }
    assert float(beta["traded"]["units_sold"]) == float(beta["traded"]["sold"]) == 0
    for item in (alpha, beta):
        traded = {key: float(value) for key, value in item["traded"].items()}
        assert float(item["value"]) + traded["sold"] - traded["bought"] == float(item["total_gain"])
        assert traded["units_bought"] - traded["units_sold"] == float(item["units"])


def test_each_holding_shows_how_its_gain_went_in_the_last_year(api, two_funds):
    write_navs(
        100, {"2019-01-31": "10", "2021-01-29": "20", "2023-01-31": "25", "2023-08-01": "28", "2024-01-31": "30"}
    )
    alpha, beta = rows(api, "/portfolio/holdings")
    assert (alpha["trend"][0], alpha["trend"][-1]) == (900.0, 1200.0)  # 60 units bought at 10, worth 25 and then 30
    assert alpha["trend"] == sorted(alpha["trend"])
    assert beta["trend"][-1] == -200.0
    assert len(alpha["trend"]) <= 25


def test_what_is_fully_sold_has_no_trend(api, make_fund):
    make_fund(100, "Alpha Fund", nav="30")
    write_navs(100, {"2023-06-01": "10", "2024-01-31": "30"})
    buy = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2023-06-01", "amount": "1000"}
    sale = {"scheme_code": 100, "txn_type": "SELL", "txn_date": "2024-01-31", "units": "100"}
    for details in (buy, sale):
        assert api.post("/transactions", json=details).status_code == 201
    [alpha] = rows(api, "/portfolio/holdings")
    assert (alpha["is_open"], alpha["trend"]) == (False, [])


def test_fund_page_traces_the_sale_and_each_lot(api, two_funds):
    [lot] = rows(api, "/portfolio/mutual-funds/100/lots")
    assert (lot["units_left"], lot["units_bought"], lot["gain_per_unit"]) == ("60.000000", "100.000000", "20.000000")
    assert (lot["gain"], lot["share_of_gain"], lot["held_days"]) == ("1200.00", "1.000000", 1826)
    assert lot["yearly_return"] == pytest.approx(3 ** (365 / 1826) - 1)
    [sale] = rows(api, "/portfolio/mutual-funds/100/sales")
    [part] = sale["parts"]
    assert (part["units"], part["held_days"], part["gain_per_unit"], part["gain"]) == (
        "40.000000",
        729,
        "10.000000",
        "400.00",
    )


def test_share_of_gain_is_left_out_at_a_loss(api, two_funds):
    assert rows(api, "/portfolio/mutual-funds/200/lots")[0]["share_of_gain"] is None


def test_timeline_follows_every_buy_and_sale(api, two_funds):
    points = {point["date"]: point for point in get(api, "timeline", asset_type="MUTUAL_FUND", ref="100")["points"]}
    first, last = points["2019-01-31"], points["2024-01-31"]
    assert (first["invested"], first["value"]) == (1000, 1000)
    assert (last["invested"], last["value"]) == (600, 1800)


def test_timeline_total_equals_the_summary(api, two_funds):
    last = get(api, "timeline")["points"][-1]
    assert (last["invested"], last["value"]) == (1600, 2600)


def test_timeline_can_start_later(api, two_funds):
    assert get(api, "timeline", since="2023-01-31")["points"][0]["date"] == "2023-01-31"
    assert get(api, "timeline", since="2001-01-01")["points"][0]["date"] == "2019-01-31"


def index_navs(scheme_code, **changes):
    write_navs(
        scheme_code, {"2019-01-01": "100", "2019-01-31": "100", "2021-01-29": "200", "2024-01-31": "400"} | changes
    )


def test_index_comparison_uses_the_same_money_on_the_same_dates(api, two_funds):
    index_navs(BENCHMARKS["NIFTY50"].scheme_codes[0])
    result = get(api, "timeline", asset_type="MUTUAL_FUND", ref="100", benchmark="NIFTY50")
    # 1000 buys 10 units at 100. Taking out 800 at 200 sells 4. The other 6 are worth 2400.
    assert result["benchmarks"][0]["value"] == "2400.00"
    assert result["points"][-1]["benchmarks"] == {"NIFTY50": 2400}


def test_index_copy_never_goes_below_zero(api, two_funds):
    index_navs(BENCHMARKS["NIFTY50"].scheme_codes[0], **{"2021-01-29": "50"})
    result = get(api, "timeline", asset_type="MUTUAL_FUND", ref="100", benchmark="NIFTY50")
    assert result["benchmarks"][0]["value"] == "0.00"


def test_older_index_fund_is_used_when_the_first_choice_is_too_new(api, two_funds):
    newer, older = BENCHMARKS["NIFTY50"].scheme_codes
    write_navs(newer, {"2022-01-01": "1", "2024-01-31": "1"})
    index_navs(older)
    result = get(api, "timeline", asset_type="MUTUAL_FUND", ref="100", benchmark="NIFTY50")
    assert result["benchmarks"][0]["value"] == "2400.00"


def test_index_without_enough_history_is_marked_unavailable(api, two_funds):
    for code in BENCHMARKS["NIFTY500"].scheme_codes:
        write_navs(code, {"2022-01-01": "1", "2024-01-31": "1"})
    result = get(api, "timeline", benchmark="NIFTY500")
    assert result["benchmarks"][0]["available"] is False
    assert result["points"][-1]["benchmarks"] == {}


def test_each_holding_gets_a_line_and_small_ones_are_grouped(api, make_fund):
    for code in range(1, 11):
        make_fund(code, f"Fund {code:02}", nav="10")
        write_navs(code, {"2024-01-01": "10", "2024-01-31": "10"})
        details = {"scheme_code": code, "txn_type": "BUY", "txn_date": "2024-01-01", "amount": str(code * 100)}
        api.post("/transactions", json=details)
    lines = get(api, "timeline/by-holding")
    assert [line["name"] for line in lines] == [*(f"Fund {code:02}" for code in range(10, 3, -1)), "3 others"]
    assert lines[-1]["points"][-1]["value"] == 600


def test_a_line_starts_at_the_first_purchase(api, two_funds, make_fund):
    make_fund(300, "Late Fund", nav="10")
    write_navs(300, {"2023-06-01": "10", "2024-01-31": "10"})
    api.post("/transactions", json={"scheme_code": 300, "txn_type": "BUY", "txn_date": "2023-06-01", "amount": "100"})
    [late] = [line for line in get(api, "timeline/by-holding") if line["name"] == "Late Fund"]
    assert late["points"][0]["value"] is None
    assert late["points"][-1]["value"] == 100


def test_chosen_holdings_side_by_side(api, two_funds):
    beta, alpha = get(api, "timeline/compare", holding=["MUTUAL_FUND:200", "MUTUAL_FUND:100", "MUTUAL_FUND:200"])
    assert (beta["name"], alpha["name"]) == ("Beta Fund", "Alpha Fund")
    assert [point["date"] for point in beta["points"]] == [point["date"] for point in alpha["points"]]
    assert alpha["points"][0] == {"date": "2019-01-31", "value": 1000, "gain": 0}
    assert alpha["points"][-1] == {"date": "2024-01-31", "value": 1800, "gain": 2}  # 60 units bought at 10, now 30
    assert beta["points"][-1] == {"date": "2024-01-31", "value": 800, "gain": -0.2}
    assert (alpha["period"]["gain"], beta["period"]["gain"]) == ("1600.00", "-200.00")


def test_compared_holdings_can_start_later_or_be_sold(api, two_funds, make_fund):
    make_fund(300, "Late Fund", nav="10")
    write_navs(300, {"2023-06-01": "10", "2024-01-31": "10"})
    late = {"scheme_code": 300, "txn_type": "BUY", "txn_date": "2023-06-01", "amount": "100"}
    sale = {"scheme_code": 200, "txn_type": "SELL", "txn_date": "2024-01-31", "units": "20"}
    for details in (late, sale):
        assert api.post("/transactions", json=details).status_code == 201
    keys = ["MUTUAL_FUND:300", "MUTUAL_FUND:200"]
    late, sold = get(api, "timeline/compare", holding=keys)
    assert (late["points"][0]["value"], late["points"][0]["gain"], late["points"][-1]["gain"]) == (None, None, 0)
    assert (sold["points"][-1]["value"], sold["points"][-1]["gain"]) == (0, None)  # nothing left to gain on
    late, _ = get(api, "timeline/compare", holding=keys, since="2022-01-01", until="2023-01-01")
    assert late["period"] is None
    assert {point["value"] for point in late["points"]} == {None}


def test_only_own_holdings_can_be_compared(api, other_api, two_funds):
    asked = {"holding": ["MUTUAL_FUND:100"]}
    assert other_api.get("/portfolio/timeline/compare", params=asked).status_code == 404
    for keys, status in (["MUTUAL_FUND:999"], 404), (["HOUSE:1"], 404), (["100"], 404), ([], 422), (["A:1"] * 9, 422):
        assert api.get("/portfolio/timeline/compare", params={"holding": keys}).status_code == status


@pytest.mark.parametrize(
    ("group", "names"),
    [
        ("category", ["Flexi Cap Fund", "Debt Scheme"]),
        ("issuer", ["Test Mutual Fund", "Beta House"]),
        ("holding", ["Alpha Fund", "Beta Fund"]),
        ("asset_type", ["MUTUAL_FUND"]),
    ],
)
def test_diversification(api, two_funds, group, names):
    slices = get(api, "allocation")[group]
    assert [item["name"] for item in slices] == names
    assert sum(float(item["share"]) for item in slices) == pytest.approx(1)


def test_empty_portfolio(api):
    assert get(api, "summary")["total"]["value"] == "0.00"
    assert get(api, "summary")["total"]["yearly_return"] is None
    assert rows(api, "/portfolio/holdings") == []
    assert get(api, "allocation") == {"asset_type": [], "category": [], "issuer": [], "holding": []}
    assert get(api, "timeline", benchmark="NIFTY50") == {"points": [], "benchmarks": [], "period": None}
    assert get(api, "timeline/by-holding") == []


def test_fully_sold_fund_keeps_its_gain(api, make_fund):
    make_fund(100, "Alpha Fund", nav="30")
    write_navs(100, {"2023-01-31": "10", "2024-01-31": "30"})
    base = {"scheme_code": 100, "amount": None}
    api.post("/transactions", json={**base, "txn_type": "BUY", "txn_date": "2023-01-31", "amount": "1000"})
    api.post("/transactions", json={**base, "txn_type": "SELL", "txn_date": "2024-01-31", "units": "100"})
    [item] = rows(api, "/portfolio/holdings")
    assert (item["is_open"], item["value"], item["total_gain"]) == (False, "0.00", "2000.00")
    assert item["yearly_return"] == pytest.approx(2, abs=0.01)
    assert get(api, "summary")["holding_count"] == 0


def test_portfolio_still_works_when_no_nav_history_can_be_reached(api, two_funds, network, nav_folder):
    for file in nav_folder.glob("*.csv"):
        file.unlink()
    network.get("https://api.mfapi.in/mf/100", status=500)
    network.get("https://api.mfapi.in/mf/200", status=500)
    assert get(api, "summary")["total"]["value"] == "2600.00"


def test_unknown_names_are_refused(api, two_funds):
    assert api.get("/portfolio/summary", params={"asset_type": "NOPE"}).status_code == 404
    assert api.get("/portfolio/timeline", params={"benchmark": "NOPE"}).status_code == 404
    assert api.get("/portfolio/timeline", params={"asset_type": "MUTUAL_FUND", "ref": "9"}).status_code == 404


def test_benchmark_list(api):
    assert [item["key"] for item in get(api, "benchmarks")] == list(BENCHMARKS)


# ---------- One period of the graph ----------


def test_a_period_separates_the_gain_from_the_money_added(api, two_funds):
    whole = get(api, "timeline")["period"]
    assert (whole["start_value"], whole["added"], whole["gain"]) == ("0.00", "1200.00", "1400.00")
    # Alpha goes from 60 x 20 to 60 x 30 with nothing added; Beta falls from 1000 to 800.
    later = get(api, "timeline", since="2021-06-01")["period"]
    assert (later["start_value"], later["added"], later["end_value"]) == ("2200.00", "0.00", "2600.00")
    assert (later["gain"], later["gain_ratio"]) == ("400.00", "0.181818")


def test_a_period_can_end_in_the_past(api, two_funds):
    result = get(api, "timeline", since="2019-02-01", until="2020-12-31")
    assert (result["points"][0]["date"], result["points"][-1]["date"]) == ("2019-02-01", "2020-12-31")
    assert result["period"]["end_value"] == "2000.00"  # before the sale and before today's prices
    lines = get(api, "timeline/by-holding", until="2020-12-31")
    assert lines[0]["points"][-1]["date"] == "2020-12-31"


def test_periods_without_data_or_the_wrong_way_round(api, two_funds):
    assert get(api, "timeline", until="2018-01-01")["points"] == []
    response = api.get("/portfolio/timeline", params={"since": "2023-01-01", "until": "2022-01-01"})
    assert response.status_code == 422


def test_the_index_is_compared_on_the_last_day_of_the_period(api, two_funds, make_fund):
    code = BENCHMARKS["NIFTY50"].scheme_codes[0]
    write_navs(code, {"2019-01-31": "10", "2020-12-31": "20", "2024-01-31": "100"})
    [index] = get(api, "timeline", benchmark="NIFTY50", until="2020-12-31")["benchmarks"]
    assert index["value"] == "4000.00"


def test_only_active_equity_funds_are_held_against_an_index():
    assert benchmark_service.index_for("Equity Scheme - Small Cap Fund") == "SMALLCAP250"
    assert benchmark_service.index_for("Equity Scheme - Flexi Cap Fund") == "NIFTY500"
    assert benchmark_service.index_for("Other Scheme - Index Funds") is None
    assert benchmark_service.index_for("Debt Scheme - Liquid Fund") is None


def test_the_purchases_of_a_holding_are_listed_newest_first(api, make_fund):
    make_fund(300, latest_nav="20")
    write_navs(300, {"2023-01-02": "10", "2023-02-01": "10", "2023-03-01": "10", "2024-01-31": "20"})
    for kind, day, amount in [
        ("BUY", "2023-01-02", "50"),
        ("BUY", "2023-02-01", "50"),
        ("BUY", "2023-03-01", "50"),
        ("SELL", "2023-03-01", "70"),
    ]:
        details = {"scheme_code": 300, "txn_type": kind, "txn_date": day, "amount": amount}
        assert api.post("/transactions", json=details).status_code == 201
    lots = rows(api, "/portfolio/mutual-funds/300/lots")
    assert [lot["bought_on"] for lot in lots] == ["2023-03-01", "2023-02-01"]
    [sale] = rows(api, "/portfolio/mutual-funds/300/sales")
    assert [part["bought_on"] for part in sale["parts"]] == ["2023-02-01", "2023-01-02"]
