"""The diversity calculator: the sums behind it, what can be compared and what the report says."""

from datetime import date

import pytest
from requests import ConnectionError

from app.calculations import diversity
from app.core.config import settings
from app.services import fund_portfolio_service
from app.services.diversity_service import LIMITS
from tests.helpers import TODAY, rows, weekday_navs, write_navs
from tests.test_fund_portfolios import buy, publish, share

SCHEMES = {
    "house/alpha": ("a1", [100], [share("HDFC", 60), share("TCS", 30, "IT", cap="Mid"), share("C", 10, asset="Cash")]),
    "house/beta": ("b1", [200], [share("HDFC", 40), share("INFY", 40, "IT"), share("GOI", 20, "Sovereign", "Debt")]),
    "house/gamma": ("c1", [300], [share("ITC", 100, "FMCG", cap="Small")]),
}


@pytest.fixture
def owned(api, db, make_fund, network):
    """Rs 1,000 in Alpha and Rs 500 in Beta. Nobody has Gamma, and nothing is known about Delta."""
    for code, name in ((100, "Alpha Fund"), (200, "Beta Fund"), (300, "Gamma Fund"), (400, "Delta Fund")):
        make_fund(code, name, nav="10", category="Equity Scheme - Flexi Cap Fund")
        write_navs(code, weekday_navs(date(2021, 1, 1), TODAY))
    publish(network, SCHEMES)
    buy(api, 100, "1000")
    buy(api, 200, "500")
    fund_portfolio_service.refresh(db, others=0)


def report(api, **params):
    response = api.get("/portfolio/diversity", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def part(result, key):
    return next(item for item in result["parts"] if item["key"] == key)


# ---------- The sums ----------


def test_pairs_are_compared_company_by_company():
    items = [{"a": 0.6, "b": 0.3}, {"a": 0.4, "c": 0.5}, {}, {"d": 1.0}]
    found = diversity.pairs(items)
    assert [(pair.first, pair.second, pair.companies) for pair in found] == [(0, 1, 1), (0, 3, 0), (1, 3, 0)]
    assert found[0].share == pytest.approx(0.4)


def test_pairs_with_more_money_count_more():
    found = diversity.pairs([{"a": 1.0}, {"a": 1.0}, {"b": 1.0}])
    assert diversity.average_overlap(found, [100, 100, 100]) == pytest.approx(1 / 3)
    assert diversity.average_overlap(found, [100, 100, 0]) == 1
    assert diversity.average_overlap([], []) is None


def test_what_only_one_holds():
    items = [{"a": 0.6, "b": 0.2}, {"a": 0.4}, {}]
    held = diversity.times_held(items)
    assert diversity.only_here(items[0], held) == pytest.approx(0.25)
    assert diversity.only_here(items[1], held) == 0
    assert diversity.only_here(items[2], held) is None


def test_parts_of_the_score_count_by_their_weight():
    assert diversity.weighted_score([(100, 3), (0, 1)]) == 75
    assert diversity.weighted_score([]) is None


def test_the_weights_make_a_hundred():
    assert sum(limit.weight for limit in LIMITS.values()) == 100


# ---------- The report ----------


def test_the_whole_portfolio(api, owned):
    result = report(api)
    assert (result["amount"], result["item_count"], result["funds_known"]) == ("1500.00", 2, 2)
    # HDFC 800, TCS 300, INFY 200 of 1,300 in shares
    assert [(item["name"], item["value"]) for item in result["largest"]] == [
        ("HDFC", "800.00"),
        ("TCS", "300.00"),
        ("INFY", "200.00"),
    ]
    assert (result["company_count"], result["shared_count"]) == (3, 1)
    assert result["shared_money"] == pytest.approx(800 / 1300)
    assert result["effective_companies"] == pytest.approx(1300**2 / (800**2 + 300**2 + 200**2))
    [pair] = result["pairs"]
    assert (pair["first"]["name"], pair["second"]["name"], pair["companies"]) == ("Alpha Fund", "Beta Fund", 1)
    assert pair["share"] == pytest.approx(0.4)
    assert result["average_overlap"] == pytest.approx(0.4)
    assert [(item["name"], item["value"]) for item in result["kinds"]] == [
        ("Equity", "1300.00"),
        ("Cash", "100.00"),
        ("Debt", "100.00"),
    ]
    assert result["items"][0]["only_here"] == pytest.approx(30 / 90)


def test_the_score_is_the_average_of_its_parts(api, owned):
    result = report(api)
    assert part(result, "overlap")["score"] == 40  # 40% lies between 60% and 10%
    assert part(result, "kinds")["score"] == 44  # 1,300 of 1,500 is 86.7%
    assert part(result, "companies")["score"] == 0
    assert sum(item["counts_for"] for item in result["parts"]) == pytest.approx(1)
    assert result["score"] == round(sum(item["score"] * item["counts_for"] for item in result["parts"]))
    # 20 for the kinds, and 80 for the rest of which only the money in shares counts
    assert part(result, "kinds")["counts_for"] == pytest.approx(20 / (20 + 80 * 1300 / 1500))


def test_only_what_was_chosen(api, owned):
    result = report(api, own="CHOSEN", holding=["MUTUAL_FUND:100"])
    assert (result["amount"], result["item_count"], result["average_overlap"]) == ("1000.00", 1, None)
    assert "overlap" not in [item["key"] for item in result["parts"]]
    assert report(api, own="MUTUAL_FUND")["item_count"] == 2
    assert report(api, own="STOCK")["item_count"] == 0


def test_one_holding_beside_a_fund_that_is_not_owned(api, owned):
    result = report(api, own="CHOSEN", holding=["MUTUAL_FUND:100"], fund=["300:1000"])
    assert [(item["name"], item["is_owned"]) for item in result["items"]] == [
        ("Alpha Fund", True),
        ("Gamma Fund", False),
    ]
    assert (result["pairs"], result["pair_count"], result["average_overlap"]) == ([], 1, 0)
    assert part(result, "overlap")["score"] == 100


def test_adding_to_a_fund_that_is_owned(api, owned):
    result = report(api, fund=["200:1500", "200:500"])
    assert [(item["name"], item["amount"], item["is_owned"]) for item in result["items"]] == [
        ("Beta Fund", "2500.00", True),
        ("Alpha Fund", "1000.00", True),
    ]


def test_the_same_amount_in_each(api, owned):
    result = report(api, equally=True)
    assert [item["amount"] for item in result["items"]] == ["750.00", "750.00"]
    assert result["amount"] == "1500.00"


def test_a_fund_whose_holdings_cannot_be_fetched(api, owned, network):
    result = report(api, fund=["400:500"])
    [delta] = [item for item in result["items"] if item["name"] == "Delta Fund"]
    assert (delta["is_known"], delta["companies"], delta["only_here"]) == (False, 0, None)
    assert (result["funds"], result["funds_known"], result["company_count"]) == (3, 2, 3)

    network.reset()
    network.get(f"{settings.FUND_DATA_URL}/index.json", body=ConnectionError())
    assert report(api, fund=["300:500"])["funds_known"] == 2


def test_deposits_alone_have_no_score(api):
    values = {"institution": "SBI", "amount": "700", "start_date": "2023-01-31", "maturity_date": "2025-01-31"}
    values |= {"rate": "7"}
    made = api.post("/investments", json={"type": "BANK_FD", "values": values})
    assert made.status_code == 201, made.text
    result = report(api)
    assert (result["score"], result["parts"], [item["name"] for item in result["kinds"]]) == (None, [], ["Debt"])
    key = result["items"][0]["key"]
    assert report(api, own="CHOSEN", holding=[key])["items"][0]["key"] == key


def test_nothing_is_chosen(api):
    for params in ({}, {"own": "CHOSEN"}, {"own": "CHOSEN", "equally": True}):
        result = report(api, **params)
        assert (result["score"], result["amount"], result["items"]) == (None, "0.00", [])


def test_companies_that_are_shared_and_those_that_are_not(api, owned):
    [hdfc] = rows(api, "/portfolio/diversity/companies", held="shared")
    assert (hdfc["name"], hdfc["amount"], hdfc["holder_count"]) == ("HDFC", "800.00", 2)
    assert [(item["name"], item["weight"]) for item in hdfc["holders"]] == [("Alpha Fund", 0.6), ("Beta Fund", 0.4)]
    assert [item["name"] for item in rows(api, "/portfolio/diversity/companies", held="single")] == ["TCS", "INFY"]


def test_every_stock_the_largest_first_or_by_overlap(api, owned):
    extra = {"fund": ["300:900"]}  # all of it in ITC, which nobody else holds
    stocks = rows(api, "/portfolio/diversity/companies", **extra)
    assert [item["name"] for item in stocks] == ["ITC", "HDFC", "TCS", "INFY"]
    by_overlap = rows(api, "/portfolio/diversity/companies", sort="overlap", **extra)
    assert [item["name"] for item in by_overlap] == ["HDFC", "ITC", "TCS", "INFY"]
    # What the stocks have in common makes the average
    assert sum(item["overlap"] for item in stocks) == pytest.approx(report(api, **extra)["average_overlap"])


def test_of_two_funds_the_smaller_part_of_a_stock_is_the_overlap(api, owned):
    [hdfc, tcs, infy] = rows(api, "/portfolio/diversity/companies")
    assert (hdfc["overlap"], tcs["overlap"], infy["overlap"]) == (pytest.approx(0.4), 0, 0)


@pytest.mark.parametrize("fund", ["300", "300:-5", "x:5", "300:1e9"])
def test_an_odd_amount_is_refused(api, owned, fund):
    assert api.get("/portfolio/diversity", params={"fund": fund}).status_code == 422


def test_what_does_not_exist_is_refused(api, other_api, owned):
    assert api.get("/portfolio/diversity", params={"fund": "300:0"}).status_code == 422
    assert api.get("/portfolio/diversity", params={"fund": "999:5"}).status_code == 404
    mine = {"own": "CHOSEN", "holding": "MUTUAL_FUND:100"}
    assert other_api.get("/portfolio/diversity", params=mine).status_code == 404
