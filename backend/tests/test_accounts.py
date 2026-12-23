"""Accounts, their balances, transfers, corrections and statements. Today is 31 January 2024."""

from datetime import date
from decimal import Decimal

import pytest

from app.models import Accounts
from app.services.balance_service import next_due
from app.services.rate_limiter import entry_throttle
from app.utils.money import rupees


def balance_of(api, account) -> str:
    return api.get(f"/accounts/{account['id']}").json()["balance"]


@pytest.fixture
def card(add_account):
    return add_account("Regalia", "2000", type="CREDIT_CARD", credit_limit="50000", statement_day=5, due_day=25)


# ---------- Balance ----------


def test_balance_is_the_opening_balance_plus_what_came_in_less_what_went_out(api, add_account, add_entry):
    hdfc = add_account()
    add_entry(hdfc, "450.50", payee="Swiggy")
    add_entry(hdfc, "2000", kind="INCOME", payee="Refund")
    assert balance_of(api, hdfc) == "11549.50"


def test_changing_or_deleting_a_transaction_changes_the_balance(api, add_account, add_entry):
    hdfc, icici = add_account(), add_account("ICICI", "500")
    entry = add_entry(hdfc, "450")
    changed = {"kind": "EXPENSE", "account_id": icici["id"], "amount": "100", "entry_date": "2024-01-30"}
    assert api.put(f"/entries/{entry['id']}", json=changed).json()["account_name"] == "ICICI"
    assert (balance_of(api, hdfc), balance_of(api, icici)) == ("10000.00", "400.00")
    assert api.delete(f"/entries/{entry['id']}").status_code == 204
    assert balance_of(api, icici) == "500.00"


def test_transactions_before_the_opening_date_do_not_change_the_balance(api, add_account, add_entry):
    hdfc = add_account()
    add_entry(hdfc, "700", entry_date="2023-12-31")
    add_entry(hdfc, "300", entry_date="2024-01-01")
    assert balance_of(api, hdfc) == "9700.00"


def test_a_transfer_moves_money_and_is_not_spending(api, add_account, add_entry):
    hdfc, cash = add_account(), add_account("Cash", "0", type="CASH")
    add_entry(hdfc, "1500", kind="TRANSFER", to_account_id=cash["id"], payee="ignored")
    assert (balance_of(api, hdfc), balance_of(api, cash)) == ("8500.00", "1500.00")
    assert api.get("/entries/spending").json()["total"] == "0.00"


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"to_account_id": None}, "Choose the account the money went to"),
        ({"to_account_id": "first"}, "Choose two different accounts"),
        ({"kind": "EXPENSE", "to_account_id": "second"}, "Only a transfer goes to another account"),
        ({"entry_date": "2024-02-01"}, "can't be in the future"),
        ({"amount": "0"}, "greater than 0"),
        ({"amount": "-5"}, "greater than 0"),
    ],
)
def test_transactions_that_make_no_sense_are_refused(api, add_account, change, message):
    ids = {"first": add_account()["id"], "second": add_account("ICICI")["id"]}
    details = {"kind": "TRANSFER", "account_id": "first", "to_account_id": "second", "amount": "5"}
    asked = {name: ids.get(value, value) for name, value in {**details, **change}.items()}
    response = api.post("/entries", json={"entry_date": "2024-01-31", **asked})
    assert response.status_code == 422
    assert message in response.text


# ---------- Credit cards ----------


def test_what_is_owed_on_a_card_counts_down_from_its_limit(api, card, add_entry):
    assert (card["opening_balance"], card["balance"], card["available"]) == ("2000.00", "-2000.00", "48000.00")
    add_entry(card, "3000", payee="Amazon")
    now = api.get(f"/accounts/{card['id']}").json()
    assert (now["balance"], now["available"], now["next_due"]) == ("-5000.00", "45000.00", "2024-02-25")


def test_paying_the_card_bill_is_a_transfer(api, card, add_account, add_entry):
    hdfc = add_account()
    add_entry(hdfc, "2000", kind="TRANSFER", to_account_id=card["id"])
    now = api.get(f"/accounts/{card['id']}").json()
    assert (now["balance"], now["next_due"], balance_of(api, hdfc)) == ("0.00", None, "8000.00")


@pytest.mark.parametrize(
    ("day", "after", "expected"),
    [
        (25, date(2024, 1, 31), date(2024, 2, 25)),
        (31, date(2024, 1, 31), date(2024, 1, 31)),
        (30, date(2024, 2, 1), date(2024, 2, 29)),
        (30, date(2024, 1, 31), date(2024, 2, 29)),
        (5, date(2023, 12, 10), date(2024, 1, 5)),
    ],
)
def test_the_next_due_date_fits_short_months(day, after, expected):
    assert next_due(Accounts(due_day=day), after) == expected


def test_a_card_can_not_become_a_bank_account(api, card):
    details = {"type": "SAVINGS", "name": "Regalia", "opening_balance": "2000", "opened_on": "2024-01-01"}
    assert api.put(f"/accounts/{card['id']}", json=details).status_code == 422


# ---------- Corrections ----------


def test_a_correction_brings_the_balance_in_step_and_stays_visible(api, add_account):
    hdfc = add_account()
    assert api.post(f"/accounts/{hdfc['id']}/correction", json={"balance": "9875.25"}).json()["balance"] == "9875.25"
    [line] = api.get(f"/accounts/{hdfc['id']}/statement").json()["items"]
    assert (line["label"], line["amount"], line["entry"]["kind"]) == ("Balance correction", "-124.75", "CORRECTION")
    assert api.get("/entries/spending").json()["total"] == "0.00"
    again = api.post(f"/accounts/{hdfc['id']}/correction", json={"balance": "9875.25"})
    assert (again.status_code, again.json()["detail"]) == (409, "The balance is already right")


def test_a_card_is_corrected_with_what_is_owed(api, card):
    fixed = api.post(f"/accounts/{card['id']}/correction", json={"balance": "2500"}).json()
    assert fixed["balance"] == "-2500.00"


def test_a_card_can_be_shown_by_the_credit_that_is_left(api, card):
    details = {**card, "card_shows": "LEFT"}
    changed = api.put(f"/accounts/{card['id']}", json=details).json()
    assert card["card_shows"] == "OWED"  # until somebody says otherwise
    assert changed["card_shows"] == "LEFT"
    assert (changed["balance"], changed["available"]) == (card["balance"], card["available"])  # only how it is shown


def test_the_credit_left_needs_a_limit(api, card):
    refused = api.put(f"/accounts/{card['id']}", json={**card, "card_shows": "LEFT", "credit_limit": None})
    assert refused.status_code == 422
    assert "Enter the credit limit" in refused.text


def test_a_correction_is_deleted_not_edited(api, add_account):
    hdfc = add_account()
    api.post(f"/accounts/{hdfc['id']}/correction", json={"balance": "1"})
    details = {"kind": "EXPENSE", "account_id": hdfc["id"], "amount": "5", "entry_date": "2024-01-31"}
    correction = api.get("/entries").json()["items"][0]["id"]
    assert api.put(f"/entries/{correction}", json=details).status_code == 422
    assert api.delete(f"/entries/{correction}").status_code == 204
    assert balance_of(api, hdfc) == "10000.00"


# ---------- Statement and graph ----------


def test_the_statement_shows_the_balance_after_each_line(api, add_account, add_entry):
    hdfc, cash = add_account(), add_account("Cash", "0", type="CASH")
    add_entry(hdfc, "1000", kind="TRANSFER", to_account_id=cash["id"], entry_date="2024-01-20")
    add_entry(hdfc, "500", payee="Zepto", entry_date="2024-01-10")
    add_entry(hdfc, "50000", kind="INCOME", payee="Acme payroll", entry_date="2024-01-20")
    page = api.get(f"/accounts/{hdfc['id']}/statement").json()
    assert [(line["label"], line["amount"], line["balance"]) for line in page["items"]] == [
        ("Acme payroll", "50000.00", "58500.00"),
        ("Transfer to Cash", "-1000.00", "8500.00"),
        ("Zepto", "-500.00", "9500.00"),
    ]
    second = api.get(f"/accounts/{hdfc['id']}/statement?limit=1&offset=2").json()
    assert (second["total"], second["items"][0]["balance"]) == (3, "9500.00")
    [other] = api.get(f"/accounts/{cash['id']}/statement").json()["items"]
    assert (other["label"], other["amount"]) == ("Transfer from HDFC", "1000.00")


def test_transactions_of_one_day_are_in_the_order_of_their_times(api, add_account, add_entry):
    account = add_account(balance="1000")
    add_entry(account, "1", payee="Dinner", entry_time="20:30")
    add_entry(account, "2", payee="Breakfast", entry_time="08:15:42")
    add_entry(account, "3", payee="No time")
    page = api.get(f"/accounts/{account['id']}/statement").json()
    assert [(line["label"], line["balance"]) for line in page["items"]] == [
        ("Dinner", "994.00"),
        ("Breakfast", "995.00"),
        ("No time", "997.00"),
    ]
    listed = api.get("/entries").json()["items"]
    assert [(item["payee"], item["entry_time"]) for item in listed] == [
        ("Dinner", "20:30:00"),
        ("Breakfast", "08:15:00"),
        ("No time", None),
    ]


def test_the_graph_runs_from_the_opening_date_to_today(api, add_account, add_entry):
    hdfc = add_account()
    add_entry(hdfc, "4000", entry_date="2024-01-15")
    points = {point["date"]: point["balance"] for point in api.get(f"/accounts/{hdfc['id']}/history").json()}
    assert (min(points), max(points)) == ("2024-01-01", "2024-01-31")
    assert (points["2024-01-14"], points["2024-01-15"]) == (10000, 6000)
    later = api.get(f"/accounts/{hdfc['id']}/history?since=2024-01-20").json()
    assert later[0] == {"date": "2024-01-20", "balance": 6000}
    assert api.get(f"/accounts/{hdfc['id']}/history?until=2023-01-01").json() == []


# ---------- Account details ----------


def test_only_what_fits_the_type_is_kept(add_account):
    cash = add_account("Wallet", type="CASH", bank="HDFC", last4="1234", upi_ids=["a.b@okhdfc"], credit_limit="5")
    assert (cash["bank"], cash["last4"], cash["upi_ids"], cash["credit_limit"]) == (None, None, [], None)
    bank = add_account(bank="HDFC Bank", last4="1234", upi_ids=["A.B@okhdfc", "a.b@okhdfc"], due_day=4)
    assert (bank["last4"], bank["upi_ids"], bank["due_day"]) == ("1234", ["a.b@okhdfc"], None)


@pytest.mark.parametrize(
    "wrong", [{"last4": "12345"}, {"last4": "12a4"}, {"upi_ids": ["nope"]}, {"opened_on": "2024-02-02"}]
)
def test_wrong_details_are_refused(api, wrong):
    details = {"type": "SAVINGS", "name": "HDFC", "opening_balance": "0", "opened_on": "2024-01-01", **wrong}
    assert api.post("/accounts", json=details).status_code == 422


def test_two_accounts_can_not_share_a_name(api, add_account):
    add_account()
    details = {"type": "SAVINGS", "name": "hdfc", "opening_balance": "0", "opened_on": "2024-01-01"}
    assert api.post("/accounts", json=details).status_code == 409


def test_a_low_balance_is_pointed_out(api, add_account, add_entry):
    hdfc = add_account(low_balance="5000")
    assert hdfc["is_low"] is False
    add_entry(hdfc, "5000.01")
    assert api.get(f"/accounts/{hdfc['id']}").json()["is_low"] is True


def test_forms_start_on_the_account_used_last(api, add_account, add_entry):
    hdfc, icici = add_account(), add_account("ICICI")
    add_entry(icici), add_entry(hdfc), add_entry(icici, entry_date="2024-01-02")
    assert [account["last_used"] for account in api.get("/accounts").json()] == [False, True]


# ---------- Closing and deleting ----------


def test_an_empty_account_can_be_closed_and_keeps_its_history(api, add_account, add_entry):
    hdfc, icici = add_account(balance="100"), add_account("ICICI")
    refused = api.put(f"/accounts/{hdfc['id']}/closing")
    assert (refused.status_code, "₹100 is still in it" in refused.json()["detail"]) == (409, True)
    entry = add_entry(hdfc, "100", payee="Zepto")
    entry_throttle.reset()
    assert api.put(f"/accounts/{hdfc['id']}/closing").status_code == 204
    assert api.get(f"/accounts/{hdfc['id']}").json()["closed_on"] == "2024-01-31"
    details = {"kind": "EXPENSE", "account_id": hdfc["id"], "amount": "5", "entry_date": "2024-01-31"}
    assert api.post("/entries", json=details).json()["detail"] == "HDFC is closed"
    # Its old transactions can still be corrected
    assert api.put(f"/entries/{entry['id']}", json={**details, "amount": "100"}).status_code == 200
    assert api.put(f"/accounts/{hdfc['id']}/closing").status_code == 409
    assert api.delete(f"/accounts/{hdfc['id']}/closing").status_code == 204
    assert api.post("/entries", json={**details, "account_id": icici["id"]}).status_code == 201


def test_only_an_unused_account_can_be_deleted(api, add_account, add_entry):
    hdfc, icici, extra = add_account(), add_account("ICICI"), add_account("Mistake")
    add_entry(hdfc, kind="TRANSFER", to_account_id=icici["id"])
    assert [api.delete(f"/accounts/{item['id']}").status_code for item in (hdfc, icici, extra)] == [409, 409, 204]


# ---------- Privacy ----------


def test_nobody_sees_or_uses_the_accounts_of_others(api, other_api, add_account, add_entry):
    hdfc = add_account()
    entry = add_entry(hdfc)
    theirs = add_account("Theirs", client=other_api)
    assert [item["name"] for item in other_api.get("/accounts").json()] == ["Theirs"]
    account = {"type": "SAVINGS", "name": "X", "opening_balance": "0", "opened_on": "2024-01-01"}
    move = {"kind": "EXPENSE", "account_id": theirs["id"], "amount": "1", "entry_date": "2024-01-31"}
    calls = [
        other_api.get(f"/accounts/{hdfc['id']}"),
        other_api.put(f"/accounts/{hdfc['id']}", json=account),
        other_api.delete(f"/accounts/{hdfc['id']}"),
        other_api.get(f"/accounts/{hdfc['id']}/statement"),
        other_api.get(f"/accounts/{hdfc['id']}/history"),
        other_api.post(f"/accounts/{hdfc['id']}/correction", json={"balance": "1"}),
        other_api.put(f"/accounts/{hdfc['id']}/closing"),
        other_api.delete(f"/accounts/{hdfc['id']}/closing"),
        other_api.put(f"/entries/{entry['id']}", json=move),
        other_api.delete(f"/entries/{entry['id']}"),
        other_api.post("/entries", json={**move, "account_id": hdfc["id"]}),
        other_api.post("/entries/check", json={**move, "account_id": hdfc["id"], "amount": "99999"}),
        other_api.post("/entries", json={**move, "kind": "TRANSFER", "to_account_id": hdfc["id"]}),
    ]
    assert {call.status_code for call in calls} == {404}
    assert other_api.get("/entries").json()["total"] == 0


@pytest.mark.parametrize(
    ("amount", "text"),
    [("0", "₹0"), ("950", "₹950"), ("3200", "₹3,200"), ("125000.5", "₹1,25,000.50"), ("-10000000", "−₹1,00,00,000")],
)
def test_rupees_are_grouped_the_indian_way(amount, text):
    assert rupees(Decimal(amount)) == text
