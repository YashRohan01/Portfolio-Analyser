"""Every account can have its own colour, and spending can be looked at for some accounts only."""

import pytest


@pytest.fixture
def three(add_account, add_entry):
    """Three accounts that each paid something, and money moved from the first to the second."""
    kotak = add_account("Kotak")
    zen = add_account("Kotak Zen", "0", type="CREDIT_CARD")
    cash = add_account("Cash", "500", type="CASH")
    add_entry(kotak, "100", payee="Swiggy")
    add_entry(zen, "250", payee="Zepto")
    add_entry(cash, "40", payee="Chai")
    add_entry(kotak, "250", kind="TRANSFER", to_account_id=zen["id"])
    return kotak, zen, cash


def change(api, account, **fields):
    details = {"type": account["type"], "name": account["name"], "opening_balance": "0", "opened_on": "2024-01-01"}
    return api.put(f"/accounts/{account['id']}", json={**details, **fields})


def test_an_account_has_one_of_our_colors_until_one_is_picked(api, add_account):
    account = add_account()
    assert (account["color"], add_account("Second")["color"]) == ("#3E63DD", "#F76B15")
    assert change(api, account, color="#E5484D").json()["color"] == "#E5484D"
    assert api.get("/accounts").json()[0]["color"] == "#E5484D"


def test_a_color_is_kept_in_capitals(add_account):
    assert add_account(color="#f5d90a")["color"] == "#F5D90A"


@pytest.mark.parametrize("color", ["red", "#FFF", "E5484D", "#E5484D;", "#GG0000", "#E5484D99", ""])
def test_anything_that_is_not_a_color_is_refused(api, add_account, color):
    account = add_account()
    assert change(api, account, color=color).status_code == 422


def test_spending_of_some_accounts(api, three):
    kotak, zen, cash = (account["id"] for account in three)
    both = api.get("/entries/spending", params={"account_id": [kotak, cash]}).json()
    assert both["total"] == "140.00"
    assert {part["ref"] for part in both["by_account"]} == {kotak, cash}
    assert api.get("/entries/spending", params={"account_id": zen}).json()["total"] == "250.00"
    assert api.get("/entries/spending").json()["total"] == "390.00"


def test_transactions_of_some_accounts_include_transfers_to_them(api, three):
    kotak, zen, cash = (account["id"] for account in three)

    def kinds(*ids):
        items = api.get("/entries", params={"account_id": ids}).json()["items"]
        return sorted(item["kind"] for item in items)

    assert kinds(zen) == ["EXPENSE", "TRANSFER"]
    assert kinds(zen, cash) == ["EXPENSE", "EXPENSE", "TRANSFER"]


def test_the_accounts_of_others_are_not_found(other_api, three):
    ids = [account["id"] for account in three]
    assert other_api.get("/entries/spending", params={"account_id": ids}).status_code == 404
    assert other_api.get("/entries", params={"account_id": ids}).status_code == 404
