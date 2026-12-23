"""Investments paid from accounts, loans, and the whole wealth. Today is Wednesday 31 January 2024.

The fund has a NAV of 10 on every working day, so units and rupees are easy to follow.
"""

import re
from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import select, update

from app.models import Accounts, InvestmentEntries, Investments, Transactions
from app.services import sip_service
from tests.helpers import TODAY, D, rows, weekday_navs, write_navs
from tests.test_stocks import ACME, trade, yahoo  # noqa: F401

FD = {
    "institution": "SBI",
    "amount": "4000",
    "start_date": "2024-01-10",
    "maturity_date": "2025-01-10",
    "rate": "7",
    "compounding": "4",
    "payout": "0",
}


@pytest.fixture(autouse=True)
def fund(make_fund, network):
    make_fund(100, "Alpha Fund", nav="10")
    write_navs(100, weekday_navs(date(2023, 1, 2), TODAY))
    network.get("https://api.mfapi.in/mf/100", json={"data": []})


@pytest.fixture
def add_sip(api):
    def add(account=None, days=("2024-01-10", "2024-02-05"), amount="1000", expected=201) -> dict:
        plan = {
            "scheme_code": 100,
            "amount": amount,
            "interval_count": 1,
            "interval_unit": "MONTH",
            "start_date": days[0],
            "installment_count": len(days),
            "changed": [{"sequence": index, "date": day} for index, day in enumerate(days)],
            "account_id": account and account["id"],
        }
        response = api.post("/sips", json=plan)
        assert response.status_code == expected, response.text
        return response.json()

    return add


def balance(api, account) -> Decimal:
    return D(api.get(f"/accounts/{account['id']}").json()["balance"])


def statement(api, account) -> list[tuple]:
    items = api.get(f"/accounts/{account['id']}/statement").json()["items"]
    return [(item["on"], D(item["amount"]), item["label"]) for item in items]


def wealth(api) -> dict:
    response = api.get("/wealth")
    assert response.status_code == 200, response.text
    return response.json()


def attention(api, kind=None) -> list[str]:
    return [item["text"] for item in wealth(api)["attention"] if kind in (None, item["kind"])]


def add_investment(api, account=None, kind="BANK_FD", values=FD, expected=201):
    body = {"type": kind, "values": values, "account_id": account and account["id"]}
    response = api.post("/investments", json=body)
    assert response.status_code == expected, response.text
    return response.json().get("id")


# ---------- SIPs ----------


def test_an_instalment_moves_money_from_the_account_into_the_fund(api, add_account, add_entry, add_sip):
    account = add_account()
    add_entry(account, "300")
    before = wealth(api)
    add_sip(account)
    after = wealth(api)
    assert balance(api, account) == 8700
    assert D(before["accounts"]) - D(after["accounts"]) == D(after["investments"]) - D(before["investments"]) == 1000
    assert before["total"] == after["total"]
    assert before["month"]["spent"] == after["month"]["spent"] == "300.00"  # an investment is not spending
    assert api.get("/entries/spending").json()["total"] == "300.00"
    assert after["month"]["invested"] == "1000.00"
    assert after["month"]["left"] == "-1300.00"
    assert statement(api, account)[1] == ("2024-01-10", D(-1000), "SIP in Alpha Fund")


def test_a_future_instalment_waits_for_its_day(api, db, add_account, add_sip, set_today):
    account = add_account()
    add_sip(account)
    assert balance(api, account) == 9000
    set_today(date(2024, 2, 6))
    write_navs(100, weekday_navs(date(2023, 1, 2), date(2024, 2, 6)))
    sip_service.run_all(db)
    assert balance(api, account) == 8000


def test_the_account_can_be_chosen_later(api, db, add_account, add_sip):
    """A SIP from before there were accounts. Purchases before the account began don't change its balance."""
    sip = add_sip(days=("2023-12-11", "2024-01-10", "2024-02-05"))
    account = add_account()
    assert balance(api, account) == 10000
    assert attention(api, "NO_ACCOUNT") == ["Which account pays your SIP in Alpha Fund?"]
    changed = api.patch(f"/sips/{sip['id']}", json={"account_id": account["id"]}).json()
    assert (changed["account_id"], changed["account_name"]) == (account["id"], "HDFC")
    assert balance(api, account) == 9000
    assert attention(api, "NO_ACCOUNT") == []
    paid_from = select(Accounts.public_id).join(Transactions, Transactions.account_id == Accounts.id)
    assert set(db.scalars(paid_from)) == {account["id"]}


def test_another_account_only_pays_from_now_on(api, add_account, add_sip):
    first, second = add_account(), add_account("ICICI")
    sip = add_sip(first)
    api.patch(f"/sips/{sip['id']}", json={"account_id": second["id"]})
    assert (balance(api, first), balance(api, second)) == (9000, 10000)
    # Correcting an old purchase keeps the account that paid it
    [item] = rows(api, f"/sips/{sip['id']}/installments")
    api.patch(f"/sips/{sip['id']}/installments/{item['id']}", json={"amount": "1500"})
    assert (balance(api, first), balance(api, second)) == (8500, 10000)


def test_an_account_is_optional_for_a_sip(api, add_account, add_sip):
    account = add_account()
    sip = add_sip(account)
    api.patch(f"/sips/{sip['id']}", json={"amount": "1200"})
    assert api.get(f"/sips/{sip['id']}").json()["account_id"] == account["id"]
    assert api.patch(f"/sips/{sip['id']}", json={"account_id": None}).json()["account_id"] is None
    assert balance(api, account) == 9000  # what it paid stays paid


def test_a_bounced_instalment_gives_the_money_and_the_units_back(api, add_account, add_sip):
    account = add_account()
    sip = add_sip(account)
    listed = f"/sips/{sip['id']}/installments"
    url = f"{listed}/{rows(api, listed)[0]['id']}"
    failed = api.patch(url, json={"failed": True}).json()
    assert rows(api, listed)[0]["status"] == "FAILED"
    assert (failed["posted_count"], failed["units"]) == (0, "0.000000")
    assert balance(api, account) == 10000
    assert D(wealth(api)["investments"]) == 0
    api.patch(url, json={"skipped": False})  # it went through after all
    assert rows(api, listed)[0]["status"] == "POSTED"
    assert balance(api, account) == 9000


@pytest.mark.parametrize("path", ["/sips", "/transactions", "/stocks/transactions", "/investments", "/loans"])
def test_somebody_elses_account_is_never_accepted(api, other_api, add_account, path):
    theirs = add_account(client=other_api)["id"]
    plan = {"interval_count": 1, "interval_unit": "MONTH", "start_date": "2024-01-10", "installment_count": 1}
    bodies = {
        "/sips": {"scheme_code": 100, "amount": "1000", **plan},
        "/transactions": {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2024-01-10", "amount": "100"},
        "/stocks/transactions": {
            "symbol": ACME,
            "txn_type": "BUY",
            "trade_date": "2024-01-10",
            "quantity": 1,
            "price": "20",
        },
        "/investments": {"type": "BANK_FD", "values": FD},
        "/loans": {"name": "Home", "owed": "100", "on": "2024-01-10"},
    }
    assert api.post(path, json={**bodies[path], "account_id": theirs}).status_code == 404


def test_a_closed_account_cant_pay_anything_new(api, add_account, add_sip):
    account = add_account(balance="0")
    api.put(f"/accounts/{account['id']}/closing")
    add_sip(account, expected=409)


# ---------- One-off purchases, shares and other investments ----------


def test_fund_purchases_and_sales(api, add_account):
    account, other = add_account(), add_account("ICICI")
    buy = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2024-01-10", "amount": "2000"}
    bought = api.post("/transactions", json={**buy, "account_id": account["id"]}).json()
    sale = {**buy, "txn_type": "SELL", "txn_date": "2024-01-15", "amount": "500", "account_id": other["id"]}
    api.post("/transactions", json=sale)
    assert (balance(api, account), balance(api, other)) == (8000, 10500)
    # Leaving the account out of an edit keeps it
    api.put(f"/transactions/{bought['id']}", json={**buy, "amount": "2500"})
    assert balance(api, account) == 7500
    api.put(f"/transactions/{bought['id']}", json={**buy, "account_id": None})
    assert balance(api, account) == 10000


def test_shares_with_charges_and_dividends(api, add_account):
    account, other = add_account(), add_account("ICICI")
    trade(api, trade_date="2024-01-16", quantity=10, price="24", charges="10", account_id=account["id"])
    assert balance(api, account) == 10000 - 250 + 15  # ₹1.50 a share on 25 January
    trade(
        api,
        txn_type="SELL",
        trade_date="2024-01-30",
        quantity=10,
        price="24",
        charges="5",
        account_id=other["id"],
    )
    assert balance(api, other) == 10235
    assert [line[2] for line in statement(api, account)] == ["Dividend from Acme Limited", "Bought Acme Limited"]


def test_shares_without_an_account_change_no_balance(api, add_account):
    account = add_account()
    trade(api, trade_date="2024-01-16", price="24")
    assert balance(api, account) == 10000


def test_a_deposit_and_its_maturity(api, add_account):
    account, other = add_account(), add_account("ICICI")
    deposit = add_investment(api, account)
    assert balance(api, account) == 6000
    api.put(f"/investments/{deposit}/closing", json={"closed_on": "2024-01-20", "amount": "4010"})
    assert balance(api, account) == 10010  # back to where it came from
    closing = {"closed_on": "2024-01-20", "amount": "4010", "account_id": other["id"]}
    api.put(f"/investments/{deposit}/closing", json=closing)
    assert (balance(api, account), balance(api, other)) == (6000, 14010)
    assert statement(api, other)[0][2] == "From Fixed deposit (FD), SBI"
    api.delete(f"/investments/{deposit}/closing")
    assert balance(api, other) == 10000


def test_metal_sold_into_another_account(api, add_account, network):
    network.get(re.compile("https://query1.*GC.*"), status=503)  # works without a world price
    account, other = add_account(), add_account("ICICI")
    values = {"bought_on": "2024-01-05", "quantity": "1", "price": "5000", "charges": "100", "purity": "24K"}
    gold = add_investment(api, account, "GOLD_COIN", values)
    sale = {"kind": "SELL", "entry_date": "2024-01-20", "quantity": "1", "price": "5200", "account_id": other["id"]}
    assert api.post(f"/investments/{gold}/entries", json=sale).status_code == 204
    assert (balance(api, account), balance(api, other)) == (4900, 15200)


def test_only_your_own_share_of_a_provident_fund_leaves_the_account(api, db, add_account):
    account = add_account()
    values = {
        "institution": "EPFO",
        "start_date": "2020-01-01",
        "balance": "200000",
        "balance_on": "2024-01-02",
        "monthly_amount": "1000",
        "employer_monthly": "900",
        "monthly_from": "2024-01-05",
    }
    add_investment(api, account, "EPF", values)
    assert balance(api, account) == 9000  # neither the balance so far nor the employer's share
    assert wealth(api)["month"]["invested"] == "1000.00"


def test_an_entry_can_use_another_account(api, add_account):
    account, other = add_account(), add_account("ICICI")
    ppf = add_investment(api, account, "PPF", {"institution": "SBI", "start_date": "2024-01-02"})
    entry = {"kind": "DEPOSIT", "entry_date": "2024-01-10", "amount": "500"}
    api.post(f"/investments/{ppf}/entries", json=entry)
    api.post(f"/investments/{ppf}/entries", json={**entry, "amount": "700", "account_id": other["id"]})
    assert (balance(api, account), balance(api, other)) == (9500, 9300)


def test_an_account_that_pays_for_something_cant_be_deleted(api, add_account, add_sip):
    account = add_account()
    add_sip(account, days=("2024-02-05",))
    response = api.delete(f"/accounts/{account['id']}")
    assert response.status_code == 409
    assert "close it instead" in response.json()["detail"]


# ---------- Savings accounts from before ----------


@pytest.fixture
def old_savings(api, db, user) -> int:
    """New ones can't be added as an investment any more, so this one is put in the database."""
    saving = Investments(
        user_id=user.id,
        type="SAVINGS_ACCOUNT",
        name="Kotak",
        institution="Kotak Bank",
        start_date=date(2023, 1, 1),
        rate=4,
    )
    db.add(saving)
    db.flush()
    db.add(InvestmentEntries(investment_id=saving.id, kind="DEPOSIT", entry_date=date(2023, 1, 1), amount=1000))
    db.commit()
    return saving.public_id


def test_a_savings_account_moves_to_accounts_and_counts_once(api, old_savings):
    before = wealth(api)
    history = api.get("/portfolio/timeline").json()["points"][:-1]
    assert attention(api, "SAVINGS") == ["Move Kotak to Accounts, so you can add spending from it."]
    account_id = api.post(f"/investments/{old_savings}/move-to-accounts").json()["id"]
    after = wealth(api)
    account = api.get(f"/accounts/{account_id}").json()
    assert (account["name"], account["bank"], account["opened_on"]) == ("Kotak", "Kotak Bank", "2024-01-31")
    assert after["total"] == before["total"] == account["balance"]
    assert D(after["investments"]) == 0
    assert D(after["newly_added"]) == D(account["balance"])
    assert api.get("/portfolio/timeline").json()["points"][:-1] == history  # the past stays
    shown = api.get(f"/investments/{old_savings}").json()
    assert (shown["moved_to_id"], shown["closed_on"]) == (account_id, "2024-01-31")
    assert attention(api) == []


def test_a_moved_savings_account_stays_moved(api, old_savings):
    api.post(f"/investments/{old_savings}/move-to-accounts")
    assert api.post(f"/investments/{old_savings}/move-to-accounts").status_code == 422
    assert api.delete(f"/investments/{old_savings}/closing").status_code == 409
    closing = {"closed_on": "2024-01-31", "amount": "5"}
    assert api.put(f"/investments/{old_savings}/closing", json=closing).status_code == 409


def test_new_savings_accounts_go_under_accounts(api):
    types = {item["key"]: item for item in api.get("/investments/types").json()}
    assert [key for key, item in types.items() if item["retired"]] == ["SAVINGS_ACCOUNT"]
    values = {"institution": "SBI", "start_date": "2024-01-01", "rate": "3"}
    add_investment(api, None, "SAVINGS_ACCOUNT", values, expected=422)


# ---------- Paying for the same thing twice ----------


def check(api, account, **details):
    draft = {"kind": "EXPENSE", "account_id": account["id"], "amount": "1000", "entry_date": "2024-01-12", **details}
    return [item["text"] for item in api.post("/entries/check", json=draft).json() if item["kind"] == "DUPLICATE"]


def test_an_instalment_that_is_also_typed(api, add_account, add_sip):
    account, other = add_account(), add_account("ICICI")
    add_sip(account)
    counted = "₹1,000 on 10 Jan 2024 is already counted: SIP in Alpha Fund. Is this the same?"
    assert check(api, account) == [counted]
    assert check(api, account, entry_date="2024-01-15") == [counted]
    assert check(api, account, entry_date="2024-01-16") == []
    assert check(api, account, amount="1001") == []
    assert check(api, account, kind="INCOME") == []
    assert check(api, other) == []
    assert check(api, account, entry_date="2024-01-31") == [
        "Your ₹1,000 SIP in Alpha Fund on 05 Feb 2024 will be counted by itself. Is this the same?"
    ]


# ---------- Loans ----------


def add_loan(api, expected=204, **changes):
    loan = {"name": "Home loan", "lender": "SBI", "owed": "500000", "on": "2024-01-10", **changes}
    assert api.post("/loans", json=loan).status_code == expected


def test_a_loan_lowers_the_wealth(api, add_account):
    account = add_account()
    add_loan(api, emi="8000", emi_day=3, account_id=account["id"])
    [loan] = api.get("/loans").json()
    assert (loan["owed"], loan["account_name"], loan["next_due"]) == ("500000.00", "HDFC", "2024-02-03")
    assert (wealth(api)["loans"], wealth(api)["total"]) == ("500000.00", "-490000.00")
    api.put(f"/loans/{loan['id']}/owed", json={"owed": "495000", "on": "2024-01-20"})
    points = {item["date"]: item["owed"] for item in api.get("/wealth/timeline").json()}
    assert (points["2024-01-09"], points["2024-01-19"], points["2024-01-20"]) == (0, 500000, 495000)


def test_changing_and_deleting_a_loan(api, other_api):
    add_loan(api)
    [loan] = api.get("/loans").json()
    url = f"/loans/{loan['id']}"
    assert other_api.put(url, json={"name": "Mine"}).status_code == 404
    assert other_api.delete(url).status_code == 404
    assert other_api.get("/loans").json() == []
    assert api.put(url, json={"name": "Car loan", "emi": "900"}).status_code == 204
    assert api.get("/loans").json()[0]["name"] == "Car loan"
    api.put(f"{url}/owed", json={"owed": "0", "on": "2024-01-31"})
    assert wealth(api)["parts"] == []  # paid off
    assert api.delete(url).status_code == 204
    assert api.get("/loans").json() == []


@pytest.mark.parametrize("change", [{"owed": "-1"}, {"on": "2024-02-01"}, {"emi_day": 5}, {"emi": "0"}, {"name": " "}])
def test_impossible_loans(api, change):
    add_loan(api, expected=422, **change)


# ---------- The whole ----------


def test_everything_together(api, add_account, add_entry, add_sip):
    bank = add_account(balance="50000", opened_on="2023-12-01")
    card = add_account("Card", "2000", type="CREDIT_CARD", opened_on="2023-12-01")
    add_entry(card, "500")
    add_entry(bank, "3000", kind="INCOME")
    add_sip(bank)
    add_loan(api, owed="10000", on="2023-12-20")
    found = wealth(api)
    assert {name: found[name] for name in ("accounts", "investments", "cards", "loans", "total")} == {
        "accounts": "52000.00",
        "investments": "1000.00",
        "cards": "2500.00",
        "loans": "10000.00",
        "total": "40500.00",
    }
    assert (found["change"], found["newly_added"]) == ("2500.00", "0.00")
    assert found["month"] == {
        "since": "2024-01-01",
        "income": "3000.00",
        "spent": "500.00",
        "invested": "1000.00",
        "left": "1500.00",
    }
    assert [(part["group"], part["name"], part["value"]) for part in found["parts"]] == [
        ("ACCOUNTS", "HDFC", "52000.00"),
        ("LOANS", "Home loan", "-10000.00"),
        ("CARDS", "Card", "-2500.00"),
        ("INVESTMENTS", "Alpha Fund", "1000.00"),
    ]
    last = api.get("/wealth/timeline").json()[-1]
    assert last == {"date": "2024-01-31", "accounts": 52000, "investments": 1000, "owed": 12500, "total": 40500}


def test_adding_an_account_is_not_a_gain(api, add_account, add_entry):
    account = add_account(opened_on="2024-01-15")
    add_entry(account, "200")
    found = wealth(api)
    assert (found["change"], found["newly_added"]) == ("-200.00", "10000.00")


def test_a_period_of_the_timeline(api, add_account):
    assert api.get("/wealth/timeline").json() == []
    add_account()
    points = api.get("/wealth/timeline", params={"since": "2024-01-10", "until": "2024-01-20"}).json()
    assert (points[0]["date"], points[-1]["date"], len(points)) == ("2024-01-10", "2024-01-20", 11)
    assert api.get("/wealth/timeline", params={"until": "2023-01-01"}).json() == []
    assert api.get("/wealth/timeline", params={"since": "2024-02-10", "until": "2024-01-01"}).status_code == 422


def test_an_empty_wealth(api):
    found = wealth(api)
    assert (found["total"], found["parts"], found["attention"]) == ("0.00", [], [])


# ---------- What needs attention ----------


def test_payments_that_the_account_cant_cover(api, add_account, add_sip):
    account = add_account(balance="3200")
    add_sip(account, days=("2024-02-02",), amount="3000")
    add_sip(account, days=("2024-02-05",), amount="5000")
    add_sip(account, days=("2024-02-06",), amount="9000")  # six days away
    assert attention(api) == [
        "Your ₹5,000 SIP in Alpha Fund is due in 5 days and HDFC has ₹200.",  # after the first one
        "Your ₹3,000 SIP in Alpha Fund is due in 2 days.",
    ]
    assert [item["is_urgent"] for item in wealth(api)["attention"]] == [True, False]


def test_paused_sips_are_not_due(api, add_account, add_sip):
    sip = add_sip(add_account(), days=("2024-02-02",))
    api.patch(f"/sips/{sip['id']}", json={"status": "PAUSED"})
    assert attention(api) == []


def test_bills_instalments_and_low_balances(api, add_account, add_entry):
    account = add_account(low_balance="20000")
    add_account("Card", "2000", type="CREDIT_CARD", due_day=1)
    add_account("Later card", "2000", type="CREDIT_CARD", due_day=20)
    rd = {
        "institution": "SBI",
        "amount": "1500",
        "start_date": "2023-12-31",
        "maturity_date": "2025-01-31",
        "rate": "6",
        "compounding": "4",
    }
    add_investment(api, account, "BANK_RD", rd)
    add_loan(api, emi="8000", emi_day=31, account_id=account["id"])
    add_entry(account, "10", payee="Ramesh")
    texts = attention(api)
    assert "The Card bill is due tomorrow. ₹2,000 is owed." in texts
    assert not any("Later card" in text for text in texts)
    assert "HDFC has ₹8,490, less than the ₹20,000 you want in it." in texts
    assert "Your ₹8,000 EMI for Home loan is due today." in texts
    assert "1 transaction has no category." in texts


def test_nothing_changes_for_what_was_there_before(api, db, add_sip):
    """Without an account, SIPs and purchases work as they did."""
    add_sip(days=("2024-01-10",))
    db.execute(update(Transactions).values(account_id=None))
    db.commit()
    found = wealth(api)
    assert (found["total"], found["month"]["invested"], found["attention"]) == ("1000.00", "0.00", [])
