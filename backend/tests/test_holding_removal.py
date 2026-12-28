"""Deleting all of a fund, stock or ETF from the menu of its row, and reaching a trade from an account's statement."""

import pytest

from tests.test_sips import create as create_fund_sip
from tests.test_sips import fund  # noqa: F401
from tests.test_stock_sips import create as create_stock_sip
from tests.test_stocks import ACME, trade, yahoo  # noqa: F401

FUND = "/portfolio/mutual-funds/100"
STOCK = f"/portfolio/stocks/{ACME}"


def buy_fund(api, **changes):
    details = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2023-11-13", "amount": "500", **changes}
    response = api.post("/transactions", json=details)
    assert response.status_code == 201, response.text
    return response.json()


def balance(api, account) -> str:
    return api.get(f"/accounts/{account['id']}").json()["balance"]


def test_a_fund_goes_with_its_purchases_sales_and_sips(api, fund, add_account):  # noqa: F811
    account = add_account(opened_on="2023-01-01")
    before = balance(api, account)
    create_fund_sip(api, account_id=account["id"])
    buy_fund(api, account_id=account["id"])
    buy_fund(api, txn_type="SELL", txn_date="2024-01-15", amount="700", account_id=account["id"])
    assert balance(api, account) != before
    assert api.get(f"{FUND}/contents").json() == {"purchases": 4, "sales": 1, "sips": 1}

    assert api.delete(FUND).status_code == 204
    assert api.get("/portfolio/holdings").json()["total"] == 0
    assert api.get("/sips").json()["total"] == api.get("/transactions").json()["total"] == 0
    assert balance(api, account) == before
    [newest, *_] = api.get("/activity").json()["items"]
    assert newest["title"] == "Deleted all of Alpha Fund"
    assert (newest["about"], newest["detail"]) == ("FUND", "4 purchases and 1 sale · 1 SIP")
    assert api.get(f"{FUND}/contents").status_code == api.delete(FUND).status_code == 404


def test_other_funds_and_other_people_keep_theirs(api, other_api, fund, make_fund):  # noqa: F811
    make_fund(200, "Another Fund")
    for client in (api, other_api):
        create_fund_sip(client)
    buy_fund(api, scheme_code=200, nav="20")
    assert api.delete(FUND).status_code == 204
    assert [item["ref"] for item in api.get("/portfolio/holdings").json()["items"]] == ["200"]
    assert other_api.get(f"{FUND}/contents").json() == {"purchases": 3, "sales": 0, "sips": 1}
    assert other_api.delete("/portfolio/mutual-funds/200").status_code == 404


def test_a_stock_goes_with_its_trades_and_sips(api):
    create_stock_sip(api)
    trade(api, trade_date="2023-11-15")
    assert api.get(f"{STOCK}/contents").json() == {"purchases": 4, "sales": 0, "sips": 1}
    assert api.delete(STOCK).status_code == 204
    assert api.get("/stocks/transactions").json()["total"] == api.get("/sips").json()["total"] == 0
    [newest, *_] = api.get("/activity").json()["items"]
    assert newest["title"].startswith("Deleted all of ") and newest["about"] == "STOCK"
    checked = api.post("/activity/undo/check", json={"ids": [newest["id"]]}).json()
    undone = api.post("/activity/undo", json={"ids": [newest["id"]], "later_count": checked["later_count"]})
    assert undone.status_code == 200, undone.text
    assert api.get(f"{STOCK}/contents").json() == {"purchases": 4, "sales": 0, "sips": 1}


@pytest.mark.parametrize("path", [FUND, STOCK, "/portfolio/stocks/NOBODY.NS"])
def test_nothing_to_delete(api, path):
    assert api.get(f"{path}/contents").status_code == api.delete(path).status_code == 404


def test_a_line_of_a_statement_leads_to_its_trade(api, fund, add_account, add_entry):  # noqa: F811
    account = add_account(opened_on="2023-01-01")
    bought = buy_fund(api, account_id=account["id"])
    share = trade(api, trade_date="2023-11-15", account_id=account["id"])
    add_entry(account)
    lines = api.get(f"/accounts/{account['id']}/statement").json()["items"]
    trades = {line["source"]: line["trade"] for line in lines if not line["label"].startswith("Dividend")}
    assert trades["MUTUAL_FUND"] == {"id": bought["id"], "kind": "funds", "on": "2023-11-13"}
    assert trades["STOCK"] == {"id": share["id"], "kind": "stocks", "on": "2023-11-15"}
    assert trades["ENTRY"] is None
