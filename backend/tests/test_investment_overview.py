"""Other assets seen together, and the page of each type, on Wednesday 31 January 2024."""

from app.models import InvestmentEntries, Investments
from tests.helpers import D, rows
from tests.test_investments import BOND, FD, GOLD, PPF, add, entry, gold_price  # noqa: F401

RD = {"institution": "SBI", "amount": "5000", "start_date": "2023-06-10", "maturity_date": "2025-06-10", "rate": "6.5"}


def overview(api, **chosen):
    response = api.get("/investments/overview", params=chosen)
    assert response.status_code == 200, response.text
    return response.json()


def names(api, **chosen):
    return [item["name"] for item in api.get("/investments", params=chosen).json()["items"]]


def test_the_menu_lists_only_what_the_user_has(api, other_api):
    assert api.get("/investments/kinds").json() == []
    add(api, "PPF", PPF)
    add(api, "BANK_FD", FD)
    add(api, "BANK_FD", {**FD, "institution": "SBI"})
    assert api.get("/investments/kinds").json() == [
        {"key": "BANK_FD", "name": "Fixed deposits", "count": 2},
        {"key": "PPF", "name": "PPF", "count": 1},
    ]
    assert other_api.get("/investments/kinds").json() == []


def test_a_savings_account_that_was_moved_leaves_the_menu(api, db, user):
    savings = Investments(user_id=user.id, type="SAVINGS_ACCOUNT", name="Old", start_date="2023-01-01", rate=3)
    db.add(savings)
    db.flush()
    db.add(InvestmentEntries(investment_id=savings.id, kind="DEPOSIT", entry_date="2023-01-01", amount=1000))
    db.commit()
    assert [item["key"] for item in api.get("/investments/kinds").json()] == ["SAVINGS_ACCOUNT"]
    assert api.post(f"/investments/{savings.public_id}/move-to-accounts").status_code == 201
    assert api.get("/investments/kinds").json() == []


def test_everything_combined(api, gold_price):  # noqa: F811
    add(api, "BANK_FD", FD)
    add(api, "BANK_FD", {**FD, "institution": "SBI", "amount": "200000", "rate": "6"})
    add(api, "GOLD_COIN", GOLD)
    result = overview(api)
    summary = api.get("/portfolio/summary", params={"asset_type": "INVESTMENT"}).json()
    assert result["totals"] == summary["total"]
    assert (result["count"], result["closed"], result["places"]) == (3, 0, ["HDFC Bank", "SBI"])
    assert [(item["key"], item["count"]) for item in result["kinds"]] == [("BANK_FD", 2), ("GOLD_COIN", 1)]
    assert sum(D(item["value"]) for item in result["kinds"]) == D(result["totals"]["value"])
    # Closer to 6%, because twice as much is in that one. Gold has no rate
    assert D("6.3") < D(result["average_rate"]) < D("6.4")
    assert result["units"] is None
    assert result["contributions"] == []


def test_choosing_types_places_and_what_is_closed(api):
    add(api, "BANK_FD", {**FD, "name": "Mine"})
    closed = add(api, "BANK_FD", {**FD, "institution": "SBI", "name": "Ended"})
    add(api, "PPF", {**PPF, "name": "Pension"})
    api.put(f"/investments/{closed}/closing", json={"closed_on": "2024-01-10", "amount": "106000"})

    assert names(api) == ["Mine", "Pension", "Ended"]  # what ended comes last
    assert names(api, kind="BANK_FD") == ["Mine", "Ended"]
    assert names(api, kind=["BANK_FD", "PPF"], place="SBI") == ["Pension", "Ended"]
    assert names(api, state="closed") == ["Ended"]
    assert names(api, state="open") == ["Mine", "Pension"]  # an empty account isn't closed

    ended = overview(api, state="closed")
    assert (ended["count"], ended["totals"]["value"], ended["totals"]["realised_gain"]) == (0, "0.00", "6000.00")
    assert ended["closed"] == overview(api, kind="PPF")["closed"] == 1
    assert ended["places"] == overview(api, kind="PPF")["places"] == ["HDFC Bank", "SBI"]
    assert api.get("/investments", params={"state": "gone"}).status_code == 422


def test_graphs_and_lists_follow_the_same_choice(api):
    add(api, "BANK_FD", FD)
    add(api, "BANK_RD", RD)
    chosen = {"asset_type": "INVESTMENT", "kind": "BANK_RD"}
    worth = overview(api, kind="BANK_RD")["totals"]["value"]
    assert api.get("/portfolio/timeline", params=chosen).json()["points"][-1]["value"] == float(worth)
    assert len(api.get("/portfolio/timeline/by-holding", params=chosen).json()) == 1
    assert api.get("/portfolio/holdings", params=chosen).json()["held"] == 1
    split = api.get("/portfolio/allocation", params=chosen).json()
    assert [item["name"] for item in split["issuer"]] == ["SBI"]
    nothing = {**chosen, "place": "Nowhere"}
    assert api.get("/portfolio/timeline", params=nothing).json()["points"] == []
    assert api.get("/portfolio/timeline/by-holding", params=nothing).json() == []


def test_what_matures_next(api):
    add(api, "BANK_FD", {**FD, "name": "Later", "maturity_date": "2027-01-31"})
    add(api, "BANK_FD", {**FD, "name": "Soon", "maturity_date": "2024-02-03"})
    add(api, "BANK_FD", {**FD, "name": "Late", "maturity_date": "2024-01-20"})
    result = overview(api)
    assert [item["name"] for item in result["maturities"]] == ["Late", "Soon", "Later"] == names(api)
    late, soon, later = (D(item["amount"]) for item in result["maturities"])
    assert D(result["maturing_soon"]) == late + soon
    assert D(result["maturity_value"]) == late + soon + later


def test_a_recurring_deposit(api):
    add(api, "BANK_RD", RD)
    result = overview(api, kind="BANK_RD")
    assert (result["instalments"], result["next_instalment"]) == ("5000.00", "2024-02-10")
    assert (result["year_start"], result["paid_this_year"]) == ("2023-04-01", "40000.00")
    row = api.get("/investments").json()["items"][0]
    assert (row["instalment"], row["next_instalment"], row["paid_this_year"]) == ("5000.00", "2024-02-10", "40000.00")
    # All of it began this year
    assert result["earned_this_year"] == row["earned_this_year"] == result["totals"]["total_gain"]


def test_interest_that_is_paid_out(api):
    fd = add(api, "BANK_FD", {**FD, "payout": "12"})
    result = overview(api)
    assert result["next_payout"]["on"] == "2024-02-29"
    paid = rows(api, f"/investments/{fd}/payouts")
    assert D(result["earned_this_year"]) == sum(D(item["amount"]) for item in paid if item["on"] >= "2023-04-01")
    assert D(result["earned_this_year"]) < D(result["totals"]["income"])  # some of it was before April


def test_ppf_knows_how_much_may_still_go_in(api):
    ppf = add(api, "PPF", {**PPF, "balance": "300000", "balance_on": "2023-05-01"})
    entry(api, ppf, kind="DEPOSIT", amount="20000", entry_date="2023-03-01", expected=204)
    entry(api, ppf, kind="DEPOSIT", amount="50000")
    result = overview(api, kind="PPF")
    # Neither last year's deposit nor the balance it was added with
    assert (result["paid_this_year"], result["yearly_limit"]) == ("50000.00", "150000.00")
    assert D(result["average_rate"]) == D("7.1")
    add(api, "PPF", {**PPF, "institution": "Post office"})
    assert overview(api, kind="PPF")["yearly_limit"] is None  # each has its own


def test_epf_tells_the_shares_apart(api):
    add(
        api,
        "EPF",
        {
            "institution": "Infosys",
            "start_date": "2020-01-01",
            "balance": "100000",
            "balance_on": "2023-10-31",
            "monthly_amount": "1800",
            "employer_monthly": "550",
            "monthly_from": "2023-11-30",
        },
    )
    assert overview(api, kind="EPF")["contributions"] == [
        {"name": "Your share", "amount": "5400.00"},
        {"name": "Employer's share", "amount": "1650.00"},
        {"name": "Balance so far", "amount": "100000.00"},
    ]


def test_metals_and_bonds_add_up_their_units(api, gold_price):  # noqa: F811
    add(api, "GOLD_COIN", GOLD)
    add(api, "GOLD_COIN", {**GOLD, "quantity": "2.5"})
    assert overview(api, kind="GOLD_COIN")["units"] == "12.500000"
    add(api, "CORPORATE_BOND", BOND)
    bonds = overview(api, kind="CORPORATE_BOND")
    assert (bonds["units"], bonds["maturity_value"], bonds["average_rate"]) == ("50.000000", "50000.00", "8.000000")
    assert bonds["next_payout"] == {"on": "2024-03-30", "amount": "2000.00"}


def test_when_a_house_was_last_valued(api):
    house = add(api, "HOUSE", {"invested_on": "2020-01-01", "first_amount": "5000000"})
    assert api.get("/investments").json()["items"][0]["valued_on"] is None
    entry(api, house, kind="VALUE", amount="6000000")
    row = api.get("/investments").json()["items"][0]
    assert (row["valued_on"], row["earned_this_year"]) == ("2023-06-01", "1000000.00")


def test_nothing_yet(api):
    result = overview(api)
    assert (result["count"], result["kinds"], result["maturities"]) == (0, [], [])
    assert result["totals"]["value"] == result["earned_this_year"] == "0.00"
    assert result["average_rate"] is result["maturity_value"] is result["next_payout"] is None
    assert api.get("/investments").json() == {"total": 0, "items": []}


def test_nobody_else_sees_it(api, other_api):
    add(api, "BANK_FD", FD)
    assert overview(other_api)["count"] == 0
    assert other_api.get("/investments").json()["total"] == 0
