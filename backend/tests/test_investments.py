"""Deposits, bonds, metals and accounts through the API, on Wednesday 31 January 2024."""

import re
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import func, select

from app.main import app
from app.models import InvestmentEntries, Investments, WorldPrices
from app.services import daily_service, investment_service
from app.services.investment_types import DEPOSIT, RECURRING, TYPES, UNITS
from tests.conftest import auth_headers
from tests.helpers import TODAY, D, rows

FD = {
    "institution": "HDFC Bank",
    "amount": "100000",
    "start_date": "2023-01-31",
    "maturity_date": "2025-01-31",
    "rate": "7",
    "compounding": "4",
    "payout": "0",
}
GOLD = {"bought_on": "2023-01-31", "quantity": "10", "price": "5500", "charges": "1650", "purity": "24K"}
BOND = {
    "institution": "Tata Capital",
    "bought_on": "2023-02-10",
    "quantity": "50",
    "price": "980",
    "face_value": "1000",
    "rate": "8",
    "payout": "2",
    "maturity_date": "2026-09-30",
    "security": "Secured",
}
PPF = {"institution": "SBI", "start_date": "2020-04-10"}


def add(api, kind, values, expected=201):
    response = api.post("/investments", json={"type": kind, "values": values})
    assert response.status_code == expected, response.text
    return response.json()["id"] if expected == 201 else response.json()["detail"]


def entry(api, investment, expected=204, **body):
    response = api.post(f"/investments/{investment}/entries", json={"entry_date": "2023-06-01", **body})
    assert response.status_code == expected, response.text
    return response.json()["detail"] if expected != 204 else None


def show(api, investment):
    """An investment with every row behind it."""
    url = f"/investments/{investment}"
    lists = ("entries", "payouts", "credited", "sales")
    return {**api.get(url).json(), **{name: rows(api, f"{url}/{name}") for name in lists}}


def world(network, symbol, prices, currency="USD"):
    days = sorted(prices)
    stamps = [int(datetime(day.year, day.month, day.day, 5, tzinfo=UTC).timestamp()) for day in days]
    result = {
        "meta": {"currency": currency},
        "timestamp": stamps,
        "indicators": {"quote": [{"close": [prices[day] for day in days]}]},
    }
    network.get(
        re.compile(rf"https://query1\.finance\.yahoo\.com/v8/finance/chart/{re.escape(symbol)}.*"),
        json={"chart": {"result": [result]}},
    )


@pytest.fixture
def gold_price(network):
    """Gold rises 10% in dollars and the dollar rises 5% in rupees."""
    world(network, "GC%3DF", {date(2023, 1, 30): 1900, date(2024, 1, 30): 2090})
    world(network, "INR%3DX", {date(2023, 1, 30): 80, date(2024, 1, 30): 84}, "INR")
    return network


# ---------- The catalogue ----------


def test_everything_ash_named_is_its_own_type():
    assert {"BANK_FD", "BANK_RD", "GOVT_BOND", "CORPORATE_BOND", "GOLD_COIN", "SILVER", "COPPER", "EPF", "PPF"} <= set(
        TYPES
    )
    assert len({item.name for item in TYPES.values()}) == len(TYPES) >= 40


def test_catalogue_describes_each_form(api):
    listed = {item["key"]: item for item in api.get("/investments/types").json()}
    assert list(listed) == list(TYPES)
    ppf = listed["PPF"]
    assert ppf["entry_kinds"] == ["DEPOSIT", "WITHDRAW", "VALUE", "RATE"]
    assert ppf["rates"][-1] == {"since": "2020-04-01", "rate": "7.100000"}
    opening = {field["name"] for field in ppf["fields"] if field["opening"]}
    assert opening == {"balance", "balance_on", "monthly_amount", "monthly_from"}
    assert listed["EPF"]["labels"] == ["Your share", "Employer's share"]


SAMPLE = {
    "money": "10000",
    "price": "100",
    "quantity": "5",
    "percent": "7",
    "date": "2027-01-31",
    "past_date": "2023-01-31",
    "text": "Somewhere",
}


def test_every_field_to_type_in_shows_an_example():
    typed = [
        field for kind in TYPES.values() for field in kind.fields if field.kind not in ("choice", "date", "past_date")
    ]
    assert [field.label for field in typed if not field.example] == []


@pytest.mark.parametrize("key", [key for key, kind in TYPES.items() if not kind.retired])
def test_every_type_can_be_added_shown_edited_and_drawn(api, key, network):
    network.get(re.compile("https://query1.*"), status=503)  # metals work without a world price too
    kind = TYPES[key]
    values = {
        field.name: field.default or SAMPLE.get(field.kind)
        for field in kind.fields
        if field.required or field.kind == "choice"
    }
    if kind.method not in (DEPOSIT, RECURRING, UNITS) and "balance" in {field.name for field in kind.fields}:
        values |= {"balance": "10000", "balance_on": "2023-01-31"}
    investment = add(api, key, values)
    shown = show(api, investment)
    assert shown["type_name"] == kind.name
    assert D(shown["value"]) > 0
    assert api.put(f"/investments/{investment}", json={"values": shown["values"]}).status_code == 204
    assert show(api, investment) == shown  # saving the form unchanged changes nothing
    holding = rows(api, "/portfolio/holdings")[0]
    assert (holding["category"], holding["value"]) == (kind.name, shown["value"])
    graph = api.get("/portfolio/timeline", params={"asset_type": "INVESTMENT", "ref": investment}).json()
    assert graph["points"][-1]["value"] == pytest.approx(float(shown["value"]), abs=0.01)


# ---------- Deposits ----------


def test_fixed_deposit(api):
    shown = show(api, add(api, "BANK_FD", FD))
    assert shown["name"] == "Fixed deposit (FD), HDFC Bank"
    assert shown["value"] == "107185.00"
    assert shown["maturity_value"] == "114888.00"
    assert shown["rate"] == "7.000000"
    assert shown["yearly_return"] == pytest.approx(0.0719, abs=0.0002)


def test_payouts_count_as_income(api):
    shown = show(api, add(api, "BANK_FD", {**FD, "payout": "4", "compounding": "0"}))
    assert shown["income"] == "6998.00"
    assert [item["on"] for item in shown["payouts"]] == ["2024-01-31", "2023-10-31", "2023-07-31", "2023-04-30"]
    assert shown["value"] == "100000.00"
    assert api.get("/portfolio/summary").json()["total"]["income"] == "6998.00"


@pytest.mark.parametrize(
    ("kind", "bought", "rate", "matures"),
    [
        ("NSC", "2023-06-01", "7.7", "2028-06-01"),
        ("KVP", "2023-06-01", "7.5", "2033-01-01"),
        ("KVP", "2021-06-01", "6.9", "2031-10-01"),
        ("SCSS", "2023-06-01", "8.2", "2028-06-01"),
    ],
)
def test_certificates_know_their_maturity(api, kind, bought, rate, matures):
    shown = show(api, add(api, kind, {"amount": "1000", "start_date": bought, "rate": rate}))
    assert shown["maturity_date"] == matures


def test_ppf_matures_fifteen_years_after_its_first_march(api):
    assert show(api, add(api, "PPF", PPF))["maturity_date"] == "2036-04-01"
    early = add(api, "PPF", {**PPF, "start_date": "2020-02-10"})
    assert show(api, early)["maturity_date"] == "2035-04-01"


def test_recurring_deposit(api):
    values = {key: FD[key] for key in ("institution", "start_date", "maturity_date", "rate", "compounding")}
    investment = add(api, "BANK_RD", {**values, "amount": "5000", "start_date": "2023-02-05"})
    shown = show(api, investment)
    assert shown["invested"] == "60000.00"
    assert D("62000") < D(shown["value"]) < D("62500")
    due = rows(api, "/portfolio/upcoming")
    assert [(item["what"], item["on"], item["amount"]) for item in due] == [("INSTALMENT", "2024-02-05", "5000.00")]


def test_closing_and_reopening(api):
    investment = add(api, "BANK_FD", FD)
    body = {"closed_on": "2023-12-01", "amount": "104000"}
    assert api.put(f"/investments/{investment}/closing", json=body).status_code == 204
    shown = show(api, investment)
    assert (shown["value"], shown["realised_gain"], shown["closed_amount"]) == ("0.00", "4000.00", "104000.00")
    assert rows(api, "/portfolio/holdings")[0]["is_open"] is False
    assert rows(api, "/portfolio/upcoming") == []
    assert api.delete(f"/investments/{investment}/closing").status_code == 204
    assert show(api, investment)["value"] == "107185.00"


def test_closing_is_checked(api):
    investment = add(api, "BANK_FD", FD)
    url = f"/investments/{investment}/closing"
    assert api.put(url, json={"closed_on": "2022-01-01", "amount": "1"}).status_code == 422
    assert api.put(url, json={"closed_on": "2024-02-01", "amount": "1"}).status_code == 422
    ppf = add(api, "PPF", {**PPF, "balance": "1000", "balance_on": "2023-06-01"})
    assert api.put(f"/investments/{ppf}/closing", json={"closed_on": "2023-05-01", "amount": "1"}).status_code == 409


# ---------- Accounts ----------


def test_ppf_from_a_passbook_balance_with_monthly_deposits(api):
    investment = add(
        api,
        "PPF",
        {
            **PPF,
            "balance": "200000",
            "balance_on": "2023-04-01",
            "monthly_amount": "5000",
            "monthly_from": "2023-05-05",
        },
    )
    shown = show(api, investment)
    assert shown["invested"] == "245000.00"  # nine deposits until January
    # 10 months on 2 lakh, and 9 + 8 ... + 1 months on the deposits, at 7.1%
    assert D(shown["value"]) - 245000 == round((D(200000) * 10 + D(5000) * 45) * D("0.071") / 12, 2)
    assert [item["monthly"] for item in shown["entries"]] == [True, False]


def test_epf_has_two_shares_and_the_declared_rates(api):
    values = {
        "institution": "Acme",
        "start_date": "2022-04-01",
        "monthly_amount": "1800",
        "employer_monthly": "550",
        "monthly_from": "2022-04-30",
    }
    shown = show(api, add(api, "EPF", values))
    assert {item["label"]: item["amount"] for item in shown["entries"]} == {
        "Your share": "1800.00",
        "Employer's share": "550.00",
    }
    months = 22
    assert shown["invested"] == f"{2350 * months}.00"
    # 2022-23 at 8.15%: contributions of April to February earn 11 + 10 ... + 1 months
    assert shown["credited"] == [{"on": "2023-03-31", "amount": f"{round(D(2350) * 66 * D('0.0815') / 12, 2)}"}]
    assert shown["rate"] == "8.250000"


def test_stopping_a_monthly_deposit(api):
    investment = add(api, "PPF", {**PPF, "monthly_amount": "1000", "monthly_from": "2023-01-05"})
    item = show(api, investment)["entries"][0]
    body = {"kind": "DEPOSIT", "entry_date": "2023-01-05", "amount": "1000", "monthly": True, "until": "2023-06-30"}
    assert api.put(f"/investments/{investment}/entries/{item['id']}", json=body).status_code == 204
    assert show(api, investment)["invested"] == "6000.00"


def test_own_rate_and_passbook_balance(api):
    investment = add(api, "PPF", {**PPF, "balance": "120000", "balance_on": "2023-04-01"})
    entry(api, investment, kind="RATE", rate="12", entry_date="2023-12-01")
    entry(api, investment, kind="VALUE", amount="130000", entry_date="2023-12-01")
    shown = show(api, investment)
    assert shown["value"] == "132600.00"  # two months at 1%
    assert shown["invested"] == "120000.00"


def test_withdrawals_are_checked(api):
    investment = add(api, "PPF", {**PPF, "balance": "1000", "balance_on": "2023-04-01"})
    message = entry(api, investment, 409, kind="WITHDRAW", amount="5000")
    assert message == "On 01 Jun 2023 this takes out ₹5,000.00, but only ₹1,011.83 is there by then."
    entry(api, investment, kind="WITHDRAW", amount="500")
    shown = show(api, investment)
    money_in = next(item for item in shown["entries"] if item["kind"] == "DEPOSIT")
    assert api.delete(f"/investments/{investment}/entries/{money_in['id']}").status_code == 409
    assert len(show(api, investment)["entries"]) == 2


def test_property_with_rent(api):
    investment = add(api, "HOUSE", {"invested_on": "2023-01-31", "first_amount": "5000000", "current_value": "5600000"})
    entry(api, investment, kind="INCOME", amount="20000", monthly=True, until="2023-12-31")
    shown = show(api, investment)
    assert (shown["value"], shown["income"], shown["total_gain"]) == ("5600000.00", "140000.00", "740000.00")
    assert shown["rate"] is None


def test_policy_with_monthly_premium(api):
    values = {"invested_on": "2023-10-31", "first_amount": "1000", "monthly_amount": "1000"}
    assert show(api, add(api, "ULIP", values))["invested"] == "4000.00"


# ---------- Bonds and metals ----------


def test_bond_pays_coupons_and_moves_to_face_value(api):
    shown = show(api, add(api, "CORPORATE_BOND", BOND))
    assert [(item["on"], item["amount"]) for item in shown["payouts"]] == [
        ("2023-09-30", "2000.00"),
        ("2023-03-30", "2000.00"),
    ]
    days, total = (TODAY - date(2023, 2, 10)).days, (date(2026, 9, 30) - date(2023, 2, 10)).days
    assert D(shown["price"]) == round(980 + D(20) * days / total, 6)
    assert shown["maturity_value"] == "50000.00"
    assert shown["price_is_estimate"] is True


def test_treasury_bill_has_no_coupon(api):
    values = {
        "institution": "RBI", "bought_on": "2023-10-31", "quantity": "100", "price": "96.5",
        "face_value": "100", "maturity_date": "2024-01-31",
    }  # fmt: skip
    shown = show(api, add(api, "T_BILL", values))
    assert (shown["value"], shown["payouts"], shown["income"]) == ("10000.00", [], "0.00")
    due = rows(api, "/portfolio/upcoming")
    assert [(item["what"], item["on"]) for item in due] == [("MATURITY", "2024-01-31")]


def test_gold_follows_the_world_price_in_rupees(api, gold_price):
    shown = show(api, add(api, "GOLD_COIN", GOLD))
    assert shown["invested"] == "56650.00"  # with charges
    assert D(shown["price"]) == D(5500) * D("1.1") * D("1.05")
    assert (shown["price_date"], shown["price_is_estimate"]) == ("2024-01-30", True)


def test_own_gold_price_wins(api, gold_price):
    investment = add(api, "GOLD_COIN", GOLD)
    entry(api, investment, kind="VALUE", price="6100", entry_date="2024-01-31")
    shown = show(api, investment)
    assert (shown["value"], shown["price_is_estimate"]) == ("61000.00", False)


def test_selling_gold_is_matched_to_purchases(api, gold_price):
    investment = add(api, "GOLD_COIN", GOLD)
    entry(api, investment, kind="BUY", quantity="5", price="6000")
    entry(api, investment, kind="SELL", quantity="12", price="6500", charges="100", entry_date="2023-12-01")
    shown = show(api, investment)
    assert D(shown["units"]) == 3
    assert [D(part["units"]) for part in shown["sales"][0]["parts"]] == [2, 10]  # the newest purchase first
    message = entry(api, investment, 409, kind="SELL", quantity="4", price="6500", entry_date="2024-01-01")
    assert message == "On 01 Jan 2024 this takes out 4.00, but only 3.00 is there by then."
    response = api.put(f"/investments/{investment}/closing", json={"closed_on": "2024-01-01", "amount": "1"})
    assert response.json()["detail"] == "Record a sale instead"


def test_sovereign_gold_bond_has_gold_price_and_interest(api, gold_price):
    values = {
        "bought_on": "2023-01-31", "quantity": "10", "price": "5500", "face_value": "5400", "rate": "2.5",
        "maturity_date": "2030-12-27",
    }  # fmt: skip
    shown = show(api, add(api, "SGB", values))
    assert shown["income"] == "1350.00"  # two half years on the issue price
    assert D(shown["price"]) > 6300


def test_world_prices_are_fetched_once_and_then_refreshed_daily(api, db, gold_price, set_today):
    add(api, "GOLD_COIN", GOLD)

    def fetched() -> int:
        return sum("yahoo" in call.request.url for call in gold_price.calls)

    calls = fetched()
    add(api, "DIGITAL_GOLD", {key: value for key, value in GOLD.items() if key != "purity"})  # already known
    assert fetched() == calls
    daily_service.run()
    assert fetched() == calls + 2
    assert db.scalar(select(func.count()).select_from(WorldPrices)) == 4


def test_daily_job_survives_a_missing_world_price(db, network):
    db.add(WorldPrices(symbol="GC=F", price_date=date(2024, 1, 1), close=1))
    db.commit()
    network.get(re.compile("https://query1.*"), status=500)
    daily_service.run()
    assert db.scalar(select(func.count()).select_from(WorldPrices)) == 1


# ---------- What the form refuses ----------


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"institution": " "}, "Fill in: Bank"),
        ({"amount": "abc"}, "This is not a number: Amount deposited (₹)"),
        ({"amount": "NaN"}, "This is not a number: Amount deposited (₹)"),
        ({"amount": "0"}, "This must be more than 0: Amount deposited (₹)"),
        ({"amount": "-5"}, "This must be more than 0: Amount deposited (₹)"),
        ({"amount": "1e13"}, "This is too large: Amount deposited (₹)"),
        ({"rate": "101"}, "This must be between 0 and 100: Interest rate (% a year)"),
        ({"start_date": "31/01/2023"}, "This is not a date: Opened on"),
        ({"start_date": "2024-02-01"}, "This can't be in the future: Opened on"),
        ({"maturity_date": "0225-01-31"}, "Check the year: Matures on"),
        ({"maturity_date": "2023-01-31"}, "The maturity date must be after the start"),
        ({"compounding": "3"}, "Choose one of the options: Interest is compounded"),
        ({"notes": "x" * 501}, "This is too long: Notes"),
        ({"colour": "red"}, "Fixed deposit (FD) has no colour"),
    ],
)
def test_wrong_answers(api, db, change, message):
    assert add(api, "BANK_FD", {**FD, **change}, expected=422) == message
    assert db.scalar(select(func.count()).select_from(Investments)) == 0


def test_unknown_type_and_balance_without_a_date(api):
    assert add(api, "LOTTERY", {}, expected=404) == "Unknown type of investment"
    assert add(api, "PPF", {**PPF, "balance": "5"}, expected=422) == "Enter the date of the balance"
    before = add(api, "PPF", {**PPF, "balance": "5", "balance_on": "2019-01-01"}, expected=422)
    assert before == "The entry on 01 Jan 2019 is before the opening date"


@pytest.mark.parametrize(
    "body",
    [
        {"kind": "DEPOSIT"},
        {"kind": "RATE"},
        {"kind": "VALUE"},
        {"kind": "VALUE", "price": "5"},
        {"kind": "BUY", "quantity": "1", "price": "1"},
        {"kind": "BUY", "quantity": "1"},
        {"kind": "SELL", "quantity": "1", "price": "1", "charges": "2"},
        {"kind": "WITHDRAW", "amount": "5", "monthly": True},
        {"kind": "DEPOSIT", "amount": "5", "until": "2023-07-01"},
        {"kind": "DEPOSIT", "amount": "5", "monthly": True, "until": "2023-05-01"},
        {"kind": "DEPOSIT", "amount": "5", "label": "Somebody else"},
        {"kind": "DEPOSIT", "amount": "5", "entry_date": "2024-02-01"},
    ],
)
def test_wrong_entries(api, db, body):
    entry(api, add(api, "PPF", PPF), 422, **body)
    assert db.scalar(select(func.count()).select_from(InvestmentEntries)) == 0


# ---------- Together with everything else ----------


def test_an_empty_account_does_not_break_the_portfolio(api):
    investment = add(api, "PPF", PPF)
    assert show(api, investment)["yearly_return"] is None
    assert rows(api, "/portfolio/holdings") == []
    assert api.get("/portfolio/timeline").json()["points"] == []


def test_portfolio_is_split_by_group(api):
    add(api, "BANK_FD", FD)
    add(api, "PPF", {**PPF, "balance": "100000", "balance_on": "2024-01-31"})
    splits = api.get("/portfolio/allocation").json()
    names = lambda group: [item["name"] for item in splits[group]]  # noqa: E731
    assert names("asset_type") == ["Bank deposits", "Retirement and long-term savings"]
    assert names("issuer") == ["HDFC Bank", "SBI"]
    lines = api.get("/portfolio/timeline/by-holding", params={"asset_type": "INVESTMENT"}).json()
    assert len(lines) == 2


def test_upcoming_lists_what_is_near_and_what_was_never_collected(api, set_today):
    add(api, "BANK_FD", {**FD, "maturity_date": "2024-02-03"})
    add(api, "BANK_FD", {**FD, "name": "Old one", "maturity_date": "2023-12-31"})
    add(api, "BANK_FD", {**FD, "name": "Far away"})
    add(api, "PO_MIS", {"amount": "90000", "start_date": "2023-10-10", "rate": "7.4"})
    due = [(item["what"], item["on"]) for item in rows(api, "/portfolio/upcoming")]
    assert due == [("MATURITY", "2023-12-31"), ("MATURITY", "2024-02-03"), ("INTEREST", "2024-02-10")]


def test_other_people_cannot_see_or_touch_it(api, make_user):
    investment = add(api, "PPF", {**PPF, "balance": "5", "balance_on": "2023-01-01"})
    item = show(api, investment)["entries"][0]["id"]
    other = TestClient(app, headers=auth_headers(make_user("ravi@example.com")))
    url = f"/investments/{investment}"
    body = {"kind": "DEPOSIT", "entry_date": "2023-06-01", "amount": "5"}
    assert other.get(url).status_code == 404
    assert other.put(url, json={"values": PPF}).status_code == 404
    assert other.delete(url).status_code == 404
    assert other.post(f"{url}/entries", json=body).status_code == 404
    assert other.put(f"{url}/entries/{item}", json=body).status_code == 404
    assert other.delete(f"{url}/entries/{item}").status_code == 404
    assert other.put(f"{url}/closing", json={"closed_on": "2023-06-01", "amount": "5"}).status_code == 404
    assert other.delete(f"{url}/closing").status_code == 404
    second = add(api, "PPF", PPF)
    assert api.delete(f"/investments/{second}/entries/{item}").status_code == 404


def test_login_is_required(client):
    for call in (("GET", "/investments/types"), ("GET", "/portfolio/upcoming"), ("POST", "/investments")):
        assert client.request(*call).status_code == 401


def test_deleting_removes_its_entries(api, db):
    investment = add(api, "PPF", {**PPF, "balance": "5", "balance_on": "2023-01-01"})
    assert api.delete(f"/investments/{investment}").status_code == 204
    assert db.scalar(select(func.count()).select_from(InvestmentEntries)) == 0


def test_opening_answers_are_all_known_questions():
    asked = {field.name for kind in TYPES.values() for field in kind.fields}
    assert asked >= investment_service.OPENING
    assert timedelta(days=60) == investment_service.SOON


# ---------- Bank deposits and the user's own figures ----------

KOTAK = {**FD, "institution": "Kotak Mahindra Bank"}


def estimate(api, expected=200, kind="BANK_FD", **changes):
    response = api.post("/investments/estimate", json={"type": kind, "values": {**KOTAK, **changes}})
    assert response.status_code == expected, response.text
    return response.json()


def test_estimate_before_saving(api, db):
    found = estimate(api)
    assert (found["on"], found["current_amount"]) == ("2024-01-31", "107185.00")
    assert found["maturity_amount"] == found["calculated_maturity"] == "114888.00"
    assert (found["current_differs"], found["maturity_differs"]) == (False, False)
    assert "every quarter for its actual days" in found["rules"]
    assert db.scalar(select(func.count(Investments.id))) == 0
    estimate(api, 422, rate=None)
    estimate(api, 422, kind="NSC")


def test_estimate_flags_only_figures_that_are_far_off(api):
    assert estimate(api, maturity_amount="114900")["maturity_differs"] is False
    far = estimate(api, maturity_amount="120000")
    assert (far["maturity_differs"], far["calculated_maturity"]) == (True, "114888.00")
    assert D(far["current_amount"]) > D("107185")  # keeps pace with the maturity amount
    current = estimate(api, current_amount="110000", current_on="2024-01-31")
    assert (current["current_differs"], current["calculated_current"]) == (True, "107185.00")
    assert D(current["maturity_amount"]) > D("114888")


def test_own_figures_are_used_everywhere(api):
    own = {"current_amount": "108000.00", "current_on": "2024-01-31", "maturity_amount": "116000.00"}
    investment = add(api, "BANK_FD", {**KOTAK, **own})
    shown = show(api, investment)
    assert (shown["value"], shown["maturity_value"], shown["total_gain"]) == ("108000.00", "116000.00", "8000.00")
    assert {name: shown["values"][name] for name in own} == own
    assert api.get("/portfolio/summary").json()["total"]["value"] == "108000.00"
    params = {"asset_type": "INVESTMENT", "ref": investment}
    assert api.get("/portfolio/timeline", params=params).json()["points"][-1]["value"] == 108000
    back = {**shown["values"], "current_amount": None, "maturity_amount": None}
    assert api.put(f"/investments/{investment}", json={"values": back}).status_code == 204
    again = show(api, investment)
    assert (again["value"], again["values"]["current_on"]) == ("107185.00", None)


def test_the_amount_so_far_needs_a_day_inside_the_deposit(api):
    assert "between the start" in add(api, "BANK_FD", {**KOTAK, "current_amount": "1", "current_on": "2023-01-31"}, 422)
    shown = show(api, add(api, "BANK_FD", {**KOTAK, "current_amount": "107000"}))
    assert shown["values"]["current_on"] == "2024-01-31"  # today


def test_own_figures_mean_nothing_when_interest_is_paid_out(api):
    shown = show(api, add(api, "BANK_FD", {**KOTAK, "payout": "4", "maturity_amount": "120000"}))
    assert (shown["maturity_value"], shown["values"]["maturity_amount"]) == ("100000.00", None)


def test_interest_is_listed_quarter_by_quarter(api, other_api):
    investment = add(api, "BANK_FD", KOTAK)
    page = api.get(f"/investments/{investment}/interest").json()
    assert (page["total"], sum(step["days"] for step in page["items"])) == (8, 731)
    assert page["items"][-1]["closing"] == "114888.00"
    assert page["rules"].startswith("Interest is added every quarter")
    assert other_api.get(f"/investments/{investment}/interest").status_code == 404
    ppf = add(api, "PPF", PPF)
    assert api.get(f"/investments/{ppf}/interest").json()["total"] == 0


def test_every_bank_follows_the_same_rule(api):
    made = [show(api, add(api, "BANK_FD", {**KOTAK, "institution": bank})) for bank in ("Kotak", "Canara", "Any")]
    assert {item["maturity_value"] for item in made} == {"114888.00"}


@pytest.mark.parametrize(
    ("changes", "words"),
    [({"compounding": "12"}, "every month"), ({"compounding": "0"}, "Simple"), ({"payout": "4"}, "each time")],
)
def test_the_rule_is_told_in_words(api, changes, words):
    assert words in estimate(api, **changes)["rules"]


# ---------- Which entry is in the way ----------


@pytest.mark.parametrize(
    ("key", "values", "paid_in", "taken_out"),
    [
        (
            "PPF",
            {**PPF, "balance": "1000", "balance_on": "2023-04-01"},
            {"kind": "DEPOSIT", "amount": "5000"},
            {"kind": "WITHDRAW", "amount": "4000"},
        ),
        (
            "GOLD_COIN",
            GOLD,
            {"kind": "BUY", "quantity": "5", "price": "6000"},
            {"kind": "SELL", "quantity": "12", "price": "6500"},
        ),
    ],
)
def test_a_refused_delete_names_the_entry_that_took_it_out(api, gold_price, key, values, paid_in, taken_out):
    investment = add(api, key, values)
    entry(api, investment, **paid_in)
    entry(api, investment, entry_date="2023-12-01", **taken_out)
    entries = {
        item["kind"]: item["id"] for item in show(api, investment)["entries"] if item["entry_date"] >= "2023-06-01"
    }
    response = api.delete(f"/investments/{investment}/entries/{entries[paid_in['kind']]}")
    assert response.status_code == 409
    in_the_way = {"id": entries[taken_out["kind"]], "kind": "other_assets", "on": "2023-12-01"}
    assert response.json()["in_the_way"] == in_the_way
