"""Goals. Today is Wednesday 31 January 2024. The fund has a NAV of 10 on every working day."""

from datetime import date

import pytest

from app.calculations import goals as sums
from app.calculations.goals import Fixed, Lump, Monthly, Target
from app.calculations.price_series import PriceSeries
from app.models import GoalLinks
from app.services import kept_reads
from tests.helpers import TODAY, D, rows, weekday_navs, write_navs
from tests.test_recurring import PPF
from tests.test_round_trips import trips  # noqa: F401
from tests.test_stocks import ACME, trade, yahoo  # noqa: F401
from tests.test_wealth import FD, add_investment, add_sip, fund  # noqa: F401

IN_5_YEARS = date(2029, 1, 31)
LAKH = 100_000


# ---------- The sums ----------


def test_the_target_rises_with_prices():
    assert Target(10 * LAKH, 0.06, TODAY).on(IN_5_YEARS) == pytest.approx(1_338_225.58, abs=0.01)


@pytest.mark.parametrize(
    "rate, becomes, needs, status",
    [(0.04, 1_037_479, 16_544, "BEHIND"), (0.08, 1_169_201, 14_317, "BEHIND"), (0.12, 1_316_564, 12_270, "NEARLY")],
)
def test_the_example_of_the_plan(rate, becomes, needs, status):
    target = Target(10 * LAKH, 0.06, TODAY).on(IN_5_YEARS)
    pieces = [Lump(2 * LAKH, rate, TODAY), Monthly(12_000, rate, TODAY)]
    expected = sums.total(pieces, IN_5_YEARS)
    more = sums.more_each_month(target - expected, rate, TODAY, IN_5_YEARS)
    assert expected == pytest.approx(becomes, abs=1) and 12_000 + more == pytest.approx(needs, abs=1)
    assert sums.status_of(expected, target) == status
    # With that much more it is exactly enough
    enough = sums.total([*pieces, Monthly(more, rate, TODAY)], IN_5_YEARS)
    assert enough == pytest.approx(target) and sums.status_of(enough, target) == "ON_TRACK"


def test_monthly_money_without_any_return_only_adds_up():
    assert Monthly(1000, 0, TODAY).worth(date(2024, 7, 31)) == pytest.approx(6000)
    assert Monthly(1000, 0, TODAY).worth(date(2024, 2, 28)) == 0  # the first month isn't over


def test_a_plan_that_ends_keeps_growing_without_new_money():
    half = Monthly(1000, 0.1, TODAY, until=date(2025, 1, 31))
    year = Monthly(1000, 0.1, TODAY).worth(date(2025, 1, 31))
    assert half.worth(date(2026, 1, 31)) == pytest.approx(year * 1.1)


def test_a_deposit_grows_at_its_own_rate_until_it_matures():
    deposit = Fixed(lambda day: 1100 if day >= date(2025, 1, 31) else 1050, date(2025, 1, 31), 0.05, TODAY)
    assert deposit.worth(date(2024, 7, 31)) == 1050
    assert deposit.worth(date(2027, 1, 31)) == pytest.approx(1100 * 1.05**2)


def test_the_later_date_is_the_first_month_that_is_enough():
    pieces, target = [Monthly(1000, 0, TODAY)], Target(20_000, 0, TODAY)
    assert sums.later_date(pieces, target, date(2025, 1, 31), date(2100, 1, 1)) == date(2025, 9, 30)
    assert sums.later_date([Lump(10, 0, TODAY)], target, date(2025, 1, 31), date(2100, 1, 1)) is None


def test_nothing_can_be_added_when_less_than_a_month_is_left():
    assert sums.more_each_month(1000, 0.1, TODAY, date(2024, 2, 20)) is None


def test_past_returns_look_at_every_period_of_that_length():
    prices = PriceSeries([(date(2020, 1, 1), D(100)), (date(2021, 1, 1), D(110)), (date(2022, 1, 1), D(99))])
    found = sums.past_returns(prices, 1)
    assert (round(found.low, 4), round(found.high, 4), found.since) == (-0.1, 0.1, date(2020, 1, 1))
    assert found.periods == 13
    assert sums.past_returns(prices, 5) is None and sums.past_returns(PriceSeries([]), 1) is None


@pytest.mark.parametrize(
    "count, unit, amount", [(1, "MONTH", 100), (3, "MONTH", 33.33), (1, "YEAR", 8.33), (2, "WEEK", 217.41)]
)
def test_other_rhythms_as_so_much_a_month(count, unit, amount):
    assert sums.each_month(100, count, unit) == pytest.approx(amount, abs=0.01)


# ---------- The API ----------


FUND = {"asset_type": "MUTUAL_FUND", "ref": "100"}


def goal(**fields) -> dict:
    return {
        "kind": "HOUSE",
        "name": "House",
        "target_amount": "10000",
        "target_date": "2029-01-31",
        "inflation": "0",
        "links": [],
        **fields,
    }


@pytest.fixture
def add(api):
    def add_goal(expected=201, client=api, **fields) -> dict:
        response = client.post("/goals", json=goal(**fields))
        assert response.status_code == expected, response.text
        return response.json()

    return add_goal


@pytest.fixture
def buy(api):
    def trade_fund(amount="4000", kind="BUY", on="2024-01-10") -> str:
        details = {"scheme_code": 100, "txn_type": kind, "amount": amount, "txn_date": on}
        response = api.post("/transactions", json=details)
        assert response.status_code == 201, response.text
        return response.json()["id"]

    return trade_fund


def get(api, item) -> dict:
    response = api.get(f"/goals/{item['id']}")
    assert response.status_code == 200, response.text
    return response.json()


def account_link(account, amount) -> dict:
    return {"asset_type": "ACCOUNT", "ref": account["id"], "amount": amount}


def test_a_share_of_a_fund_and_its_sip_count(api, add, add_sip, buy):  # noqa: F811
    buy("3000")
    sip = {"scheme_code": 100, "amount": "1000", "interval_count": 1, "interval_unit": "MONTH"}
    assert api.post("/sips", json=sip | {"start_date": "2024-02-29"}).status_code == 201
    found = add(links=[{**FUND, "share": "50"}])
    assert (found["now"], found["each_month"], found["status"]) == ("1500.00", "500.00", "ON_TRACK")
    wanted = Lump(1500, 0.1, TODAY).worth(IN_5_YEARS) + Monthly(500, 0.1, TODAY).worth(IN_5_YEARS)
    assert float(found["expected"]) == pytest.approx(wanted, abs=0.01)
    assert float(found["low"]) < wanted < float(found["high"])
    # The user can leave the SIP out
    assert api.put(
        f"/goals/{found['id']}", json=goal(links=[{**FUND, "share": "50", "counts_regular": False}])
    ).is_success
    after = get(api, found)
    assert (after["each_month"], after["status"]) == ("0.00", "BEHIND")
    assert float(after["expected"]) == pytest.approx(Lump(1500, 0.1, TODAY).worth(IN_5_YEARS), abs=0.01)


def test_what_is_missing_closes_the_gap(api, add, buy):
    buy("1000")
    found = add(links=[{**FUND, "share": "100"}], monthly_in="SHARES")
    assert found["status"] == "BEHIND" and found["enough_on"] > "2029-01-31"
    more = str(D(found["more_each_month"]) + D("0.01"))
    closed = goal(links=[{**FUND, "share": "100"}], monthly=more, monthly_in="SHARES", goal_id=found["id"])
    preview = api.post("/goals/preview", json=closed).json()
    assert (preview["status"], preview["more_each_month"], preview["enough_on"]) == ("ON_TRACK", None, None)
    assert get(api, found)["monthly"] == "0.00", "a preview was saved"


def test_a_goal_without_money_says_so(add):
    found = add(monthly_in="CASH", target_date="2024-12-31", target_amount="1100")
    assert (found["status"], found["now"], found["enough_on"]) == ("NOTHING_LINKED", "0.00", None)
    assert 98 < float(found["more_each_month"]) < 100  # 11 months, and a little interest


def test_never_more_than_all_of_an_investment(api, add, buy):
    buy()
    house = add(links=[{**FUND, "share": "60"}])
    error = add(422, name="Car", links=[{**FUND, "share": "50"}])
    assert "Only 40% of Alpha Fund is free" in error["detail"]
    add(name="Car", links=[{**FUND, "share": "40"}])
    # Its own share is free when it is edited
    assert api.put(f"/goals/{house['id']}", json=goal(links=[{**FUND, "share": "55"}])).status_code == 204
    assert api.put(f"/goals/{house['id']}", json=goal(links=[{**FUND, "share": "61"}])).status_code == 422
    assert get(api, house)["links"][0]["share"] == "55.000000"


def test_a_done_goal_gives_its_share_back(api, add, buy):
    buy()
    house = add(links=[{**FUND, "share": "100"}])
    assert api.put(f"/goals/{house['id']}/done", json={"done": True}).status_code == 204
    assert get(api, house)["status"] == "DONE"
    car = add(name="Car", links=[{**FUND, "share": "80"}])
    refused = api.put(f"/goals/{house['id']}/done", json={"done": False})
    assert refused.status_code == 409 and "More than 100%" in refused.json()["detail"]
    api.delete(f"/goals/{car['id']}")
    assert api.put(f"/goals/{house['id']}/done", json={"done": False}).status_code == 204


def test_an_account_is_shared_out_by_importance(api, add, add_account):
    account = add_account(balance="1000")
    first = add(links=[account_link(account, "700")])
    second = add(name="Car", links=[account_link(account, "700")])
    assert (first["now"], second["now"]) == ("700.00", "300.00")
    assert api.put("/goals/order", json={"ids": [second["id"], first["id"]]}).status_code == 204
    page = api.get("/goals").json()["items"]
    assert [(item["name"], item["now"]) for item in page] == [("Car", "700.00"), ("House", "300.00")]


def test_a_closed_account_counts_for_nothing(api, add, add_account):
    account = add_account(balance="0")
    found = add(links=[account_link(account, "500")])
    assert api.put(f"/accounts/{account['id']}/closing").is_success
    assert (get(api, found)["now"], get(api, found)["links"]) == ("0.00", [])


def test_a_fixed_deposit_counts_with_its_real_rate(api, add):
    ref = add_investment(api)
    deposit = api.get(f"/investments/{ref}").json()
    until = {"target_date": "2025-01-10", "links": [{"asset_type": "INVESTMENT", "ref": ref, "share": "100"}]}
    found = add(**until)
    assert found["expected"] == found["low"] == found["high"] == deposit["maturity_value"]
    link = found["links"][0]
    assert (link["rate"], link["rate_is_own"], link["matures_on"]) == ("7.000000", True, "2025-01-10")
    # Before that it is only worth what it earned so far
    early = api.post("/goals/preview", json=goal(**until | {"target_date": "2024-08-10"}, goal_id=found["id"])).json()
    assert 4000 < float(early["expected"]) < float(deposit["maturity_value"])


def test_a_recurring_payment_into_ppf_counts(api, add, add_account):
    ppf = add_investment(api, None, "PPF", PPF)
    entry = {"kind": "DEPOSIT", "entry_date": "2023-02-01", "amount": "1000"}
    assert api.post(f"/investments/{ppf}/entries", json=entry).is_success
    account = add_account()
    plan = {"name": "PPF", "amount": "500", "account_id": account["id"], "investment_id": ppf, "interval_count": 1}
    plan |= {"interval_unit": "MONTH", "start_date": "2024-02-10", "add_past": True}
    assert api.post("/recurring", json=plan).status_code == 204
    found = add(links=[{"asset_type": "INVESTMENT", "ref": ppf, "share": "100"}])
    assert (found["each_month"], found["links"][0]["rate_is_own"]) == ("500.00", True)


def test_a_sale_asks_where_the_money_went(api, db, add, add_account, buy):
    account = add_account()
    buy()
    found = add(links=[{**FUND, "share": "50"}])
    buy("1000", "SELL", "2024-01-20")
    asked = get(api, found)
    assert asked["sold"] == 1 and asked["links"][0]["sold"] == "500.00"
    link = asked["links"][0]["id"]
    assert api.post(f"/goals/links/{link}/sold", json={"account_id": account["id"]}).status_code == 204
    after = get(api, found)
    assert after["sold"] == 0 and after["now"] == "2000.00"
    assert {item["asset_type"]: item["value"] for item in after["links"]} == {
        "MUTUAL_FUND": "1500.00",
        "ACCOUNT": "500.00",
    }
    assert api.post(f"/goals/links/{link}/sold", json={}).status_code == 409
    # The rest is sold and spent, so nothing of the fund is left to count
    buy("3000", "SELL", "2024-01-25")
    assert api.post(f"/goals/links/{link}/sold", json={}).status_code == 204
    assert [item["asset_type"] for item in get(api, found)["links"]] == ["ACCOUNT"]


def test_a_sale_from_before_the_link_is_not_asked_about(add, buy):
    buy()
    buy("1000", "SELL", "2024-01-20")
    assert add(links=[{**FUND, "share": "50"}])["sold"] == 0


def test_a_sold_investment_can_stay_but_not_be_added(api, add, buy):
    buy()
    found = add(links=[{**FUND, "share": "50"}])
    buy("4000", "SELL", "2024-01-20")
    assert get(api, found)["links"][0]["is_gone"] is True
    assert api.put(f"/goals/{found['id']}", json=goal(links=[{**FUND, "share": "50"}])).status_code == 204
    assert "You don't have an investment" in add(422, links=[{**FUND, "share": "10"}])["detail"]


def test_a_stock_with_dividends_counts_only_its_sales(api, add, yahoo):  # noqa: F811
    trade(api)
    found = add(links=[{"asset_type": "STOCK", "ref": ACME, "share": "100"}])
    assert found["sold"] == 0 and D(found["now"]) > 0
    trade(api, txn_type="SELL", trade_date="2024-01-24", quantity=4, price="120", charges="5")
    link = get(api, found)["links"][0]
    assert link["sold"] == "475.00"


@pytest.mark.parametrize("day", ["2024-01-31", "2023-12-31"])
def test_a_new_goal_is_in_the_future(add, day):
    assert "Pick a date after today" in add(422, target_date=day)["detail"]


def test_a_goal_whose_date_has_come_is_compared_with_today(api, add, buy, set_today):
    buy()
    found = add(target_amount="5000", target_date="2024-02-29", links=[{**FUND, "share": "100"}])
    for day in (date(2024, 2, 29), date(2024, 4, 1)):
        set_today(day)
        then = get(api, found)
        assert (then["is_due"], then["expected"], then["status"]) == (True, "4000.00", "BEHIND")
        assert (then["more_each_month"], then["enough_on"], then["points"], then["past"]) == (None, None, [], None)
    # Its name can still be changed
    late = goal(target_amount="5000", target_date="2024-02-29", name="Home", links=[{**FUND, "share": "100"}])
    assert api.put(f"/goals/{found['id']}", json=late).status_code == 204


def test_a_new_amount_is_in_the_money_of_today(api, add, set_today):
    found = add(inflation="6")
    set_today(date(2024, 6, 30))
    api.put(f"/goals/{found['id']}", json=goal(inflation="6", name="Home"))
    assert get(api, found)["priced_on"] == "2024-01-31"
    api.put(f"/goals/{found['id']}", json=goal(inflation="6", target_amount="12000"))
    assert get(api, found)["priced_on"] == "2024-06-30"


@pytest.mark.parametrize(
    "wrong",
    [
        {"target_amount": "0"},
        {"name": "  "},
        {"inflation": "31"},
        {"monthly": "-1"},
        {"target_date": "2100-01-02"},
        {"links": [{**FUND, "share": "0"}]},
        {"links": [{**FUND, "share": "101"}]},
        {"links": [{**FUND, "amount": "100"}]},
        {"links": [{"asset_type": "ACCOUNT", "ref": "x", "share": "10"}]},
        {"links": [{**FUND, "share": "10"}, {**FUND, "share": "20"}]},
        {"links": [{**FUND, "ref": "999", "share": "10"}]},
    ],
)
def test_wrong_input_is_refused(add, buy, wrong):
    buy()
    add(422, **wrong)


def test_choices_say_how_much_is_free(api, add, add_account, buy):
    buy()
    account = add_account(balance="1000")
    add_account("Card", "0", type="CREDIT_CARD", credit_limit="5000", statement_day=1, due_day=10)
    found = add(links=[{**FUND, "share": "30"}, account_link(account, "400")])
    items = {item["name"]: item for item in rows(api, "/goals/choices")}
    assert set(items) == {"Alpha Fund", "HDFC"}
    assert (items["Alpha Fund"]["free_share"], items["HDFC"]["free_amount"]) == ("70.000000", "600.00")
    assert items["Alpha Fund"]["returns"] == "SHARES"
    own = {item["name"]: item for item in rows(api, "/goals/choices", goal_id=found["id"], text="alpha")}
    assert list(own) == ["Alpha Fund"] and own["Alpha Fund"]["free_share"] == "100.000000"


def test_what_has_no_goal_and_which_goals_an_investment_has(api, add, buy):
    buy()
    add(links=[{**FUND, "share": "25"}])
    page = api.get("/goals").json()
    assert (page["invested"], page["without_goal"], page["running"]) == ("4000.00", "3000.00", 1)
    of = api.get("/goals/of", params=FUND).json()
    assert [(item["name"], item["share"]) for item in of] == [("House", "25.000000")]
    assert api.get("/goals/of", params={**FUND, "ref": "abc"}).json() == []


def test_expected_returns_can_be_changed(api, add, buy):
    buy()
    found = add(links=[{**FUND, "share": "100"}])
    body = {"shares": "0", "debt": "5", "gold": "5", "cash": "2", "other": "5"}
    assert api.put("/goals/returns", json=body).status_code == 204
    assert api.get("/goals/returns").json()["shares"] == "0.000000"
    assert get(api, found)["expected"] == "4000.00"
    assert api.put("/goals/returns", json={**body, "shares": "31"}).status_code == 422


def test_the_past_of_an_index_fund_is_shown_when_it_is_long_enough(api, add, network):
    write_navs(120716, weekday_navs(date(2020, 1, 1), TODAY))
    assert add(target_date="2025-01-31")["past"]["middle"] == 0
    assert add(target_date="2034-01-31")["past"] is None


def test_goals_are_private(api, other_api, add, buy):
    buy()
    found = add(links=[{**FUND, "share": "100"}])
    assert other_api.get(f"/goals/{found['id']}").status_code == 404
    assert other_api.delete(f"/goals/{found['id']}").status_code == 404
    link = found["links"][0]["id"]
    assert other_api.post(f"/goals/links/{link}/sold", json={}).status_code == 404
    assert other_api.get("/goals").json()["total"] == 0
    assert other_api.get("/goals/of", params=FUND).json() == []


def test_deleting_an_investment_takes_it_out_of_the_goal(api, db, add):
    ref = add_investment(api)
    found = add(links=[{"asset_type": "INVESTMENT", "ref": ref, "share": "100"}])
    assert api.delete(f"/investments/{ref}").is_success
    assert get(api, found)["links"] == [] and db.query(GoalLinks).count() == 0


def test_goals_are_in_the_history_and_can_be_undone(api, add, buy):
    buy()
    found = add(links=[{**FUND, "share": "60"}])
    api.delete(f"/goals/{found['id']}")
    first = api.get("/activity").json()["items"][0]
    assert (first["about"], first["title"]) == ("GOAL", "Deleted the goal House")
    add(name="Car", links=[{**FUND, "share": "60"}])
    refused = api.post("/activity/undo", json={"ids": [first["id"]]})
    assert refused.status_code == 409 and "More than 100%" in refused.json()["detail"]
    car = api.get("/goals").json()["items"][0]
    api.delete(f"/goals/{car['id']}")
    assert api.post("/activity/undo", json={"ids": [first["id"]]}).is_success
    assert get(api, found)["links"][0]["share"] == "60.000000"


def test_many_goals_take_as_many_trips_as_one(api, trips, add, buy):  # noqa: F811
    buy()
    add(links=[{**FUND, "share": "10"}])
    kept_reads.forget()  # nothing is known yet, both times
    one = trips(lambda: api.get("/goals"))
    for number in range(3):
        add(name=f"Goal {number}", links=[{**FUND, "share": "10"}])
    kept_reads.forget()
    assert trips(lambda: api.get("/goals")) == one < 30
