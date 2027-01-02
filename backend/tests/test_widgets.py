"""The figures for the phone's home screen. Today is Wednesday 31 January 2024."""

import pytest

from tests.helpers import D


def figures(api) -> dict:
    response = api.get("/widgets")
    assert response.status_code == 200, response.text
    return response.json()


def test_somebody_new_sees_zeros(api):
    answer = figures(api)
    assert answer["day"] == "2024-01-31"
    assert (answer["today"], answer["month"], answer["wealth"]) == ("0.00", "0.00", "0.00")
    assert answer["daily_average"] is None
    assert answer["next_payment"] is answer["next_sip"] is None
    assert answer["two_weeks"] == [0] * 14
    assert answer["by_category"] == answer["last_expenses"] == answer["accounts"] == []


@pytest.fixture
def spending(add_account, add_entry):
    account = add_account(opened_on="2023-01-01")
    for day, amount, payee in (
        ("2024-01-28", "300", "Zomato"),
        ("2024-01-30", "90", None),
        ("2024-01-31", "150", "Swiggy"),
        ("2024-01-31", "50", "Uber"),
    ):
        add_entry(account, entry_date=day, amount=amount, **({"payee": payee} if payee else {}))
    return account


def test_today_is_compared_with_the_days_since_the_first_expense(api, spending):
    answer = figures(api)
    assert answer["today"] == "200.00"
    assert answer["daily_average"] == "130.00"  # 390 in the three days before today
    assert answer["month"] == "590.00"
    assert answer["two_weeks"][-4:] == [300, 0, 90, 200]
    assert sum(D(part["amount"]) for part in answer["by_category"]) == 200


def test_the_last_three_expenses_have_a_name(api, spending):
    last = figures(api)["last_expenses"]
    assert {item["name"] for item in last[:2]} == {"Swiggy", "Uber"}
    assert last[2]["amount"] == "90.00"
    assert last[2]["name"]


def test_the_figures_are_those_of_the_pages(api, spending):
    answer = figures(api)
    assert answer["accounts"] == [{"id": spending["id"], "name": spending["name"], "balance": "9410.00"}]
    assert answer["wealth"] == api.get("/wealth").json()["total"] == "9410.00"


def test_a_card_bill_is_the_next_payment(api, add_account, add_entry):
    card = add_account(type="CREDIT_CARD", name="Visa", balance="0", opened_on="2023-01-01", due_day=5)
    add_entry(card, entry_date="2024-01-30", amount="1200")
    payment = figures(api)["next_payment"]
    assert payment == {"name": "Visa", "amount": "1200.00", "on": "2024-02-05", "is_estimate": False}


def test_others_see_nothing_of_it(api, other_api, spending):
    assert figures(other_api)["today"] == "0.00"
