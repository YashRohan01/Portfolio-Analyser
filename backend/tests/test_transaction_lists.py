"""The transactions page: one tab for each kind, the same filters for all of them, and deleting from it."""

from datetime import date

import pytest

from tests.helpers import TODAY, D, rows, write_navs
from tests.test_stocks import ACME, chart, chart_url, trade, weekdays, yahoo  # noqa: F401
from tests.test_wealth import add_investment

ETF = "NIFTYBEES.NS"
FD = {
    "name": "Holiday money",
    "institution": "HDFC Bank",
    "amount": "50000",
    "start_date": "2024-01-10",
    "maturity_date": "2026-01-10",
    "rate": "7",
    "compounding": "4",
}
GOLD = {"name": "Coins", "bought_on": "2024-01-10", "quantity": "10", "price": "5500", "charges": "450"}


@pytest.fixture
def fund(make_fund):
    make_fund(100, "Parag Parikh Flexi Cap Fund - Direct Plan - Growth", nav="10")
    write_navs(100, {"2024-01-01": "10", "2024-01-31": "10"})


@pytest.fixture
def etf(yahoo, network):  # noqa: F811
    closes = weekdays(date(2023, 1, 2), TODAY)
    network.get(chart_url(ETF), json=chart(closes, instrumentType="ETF", longName="Nifty 50 ETF"))


@pytest.fixture
def buy(api, fund):
    def add(account=None, amount="1000", txn_type="BUY", on="2024-01-02"):
        body = {"scheme_code": 100, "txn_type": txn_type, "txn_date": on, "amount": amount}
        response = api.post("/transactions", json={**body, "account_id": account and account["id"]})
        assert response.status_code == 201, response.text
        return response.json()

    return add


@pytest.fixture
def two(add_account):
    return add_account("HDFC Salary", "500000"), add_account("ICICI", "500000")


def counts(api, **asked):
    return {name: count for name, count in api.get("/transactions/counts", params=asked).json().items() if count}


def payees(api, **asked):
    return [item["payee"] for item in rows(api, "/entries", **asked)]


# ---------- Finding ----------


@pytest.fixture
def food(two, add_entry):
    hdfc, icici = two
    add_entry(hdfc, "1500.50", payee="Swiggy", note="Dinner with Asha", entry_date="2024-01-05")
    add_entry(icici, "150", payee="Uber", entry_date="2024-01-20")
    add_entry(hdfc, "2000", kind="TRANSFER", to_account_id=icici["id"], entry_date="2024-01-25")
    return hdfc, icici


@pytest.mark.parametrize(
    ("q", "found"),
    [
        ("swig", ["Swiggy"]),
        ("ASHA", ["Swiggy"]),
        ("transport", ["Uber"]),  # the category
        ("cab", ["Uber"]),  # the subcategory
        ("icici", [None, "Uber"]),  # either side of a transfer
        ("hdfc dinner", ["Swiggy"]),  # each word, wherever it is
        ("dinner uber", []),
        ("1500", ["Swiggy"]),
        ("1,500", ["Swiggy"]),
        ("₹1,500.50", ["Swiggy"]),
        ("rs. 1500.5", ["Swiggy"]),
        ("1500.4", []),
        ("150", ["Uber"]),  # not everything that starts like it
        ("hdfc 2000", [None]),
        ("transfer", [None]),
        ("%", []),
        ("   ", [None, "Uber", "Swiggy"]),
    ],
)
def test_a_search_looks_at_names_notes_categories_accounts_and_amounts(api, food, q, found):
    assert payees(api, q=q) == found


def test_several_accounts_dates_amounts_and_categories_narrow_the_list(api, food, add_account, add_entry):
    hdfc, icici = food
    add_entry(add_account("Cash", type="CASH"), "10", payee="Tea")
    assert payees(api, account_id=[hdfc["id"]]) == [None, "Swiggy"]
    assert payees(api, account_id=[hdfc["id"], icici["id"]]) == [None, "Uber", "Swiggy"]
    assert payees(api, since="2024-01-05", until="2024-01-20") == ["Uber", "Swiggy"]
    assert payees(api, lowest="150", highest="1500.5") == ["Uber", "Swiggy"]
    mains = {item["name"]: item["id"] for item in api.get("/categories").json() if item["parent_id"] is None}
    [transport] = [mains[name] for name in mains if name == "Transport"]
    [uber] = rows(api, "/entries", category_id=[transport])
    swiggy = rows(api, "/entries", q="swiggy")[0]
    assert uber["payee"] == "Uber"
    assert payees(api, category_id=[transport, swiggy["category_id"]]) == ["Uber", "Swiggy"]
    assert api.get("/entries", params={"lowest": "-1"}).status_code == 422


def test_another_users_account_cannot_be_asked_for(api, other_api, food):
    assert other_api.get("/transactions/counts", params={"account_id": food[0]["id"]}).status_code == 404
    assert counts(other_api) == {}


def test_every_kind_has_its_own_tab_and_a_search_says_where_it_was_found(api, two, add_entry, buy, etf):
    hdfc, icici = two
    add_entry(hdfc, "1000", payee="Parag Medicals")
    buy(hdfc)
    buy(icici, "2500", on="2024-01-03")
    buy(hdfc, "500", "SELL", "2024-01-31")
    trade(api, account_id=hdfc["id"], charges="7.5", trade_date="2024-01-16", price="24")
    trade(api, symbol=ETF, account_id=icici["id"], trade_date="2024-01-16", quantity=5)
    add_investment(api, hdfc, "BANK_FD", FD)
    add_investment(api, icici, "GOLD_COIN", GOLD)
    everything = {"bank": 1, "funds": 3, "stocks": 1, "etfs": 1, "fixed_deposits": 1, "other_assets": 1}
    assert counts(api) == everything
    assert counts(api, account_id=[item["id"] for item in two]) == everything
    assert counts(api, account_id=icici["id"]) == {"funds": 1, "etfs": 1, "other_assets": 1}
    assert counts(api, q="parag") == {"bank": 1, "funds": 3}
    assert counts(api, q="1000") == {"bank": 1, "funds": 1}
    assert counts(api, q="flexi sold") == {"funds": 1}
    assert counts(api, q="247.50") == {"stocks": 1}  # with its charges
    assert counts(api, q="55,450") == {"other_assets": 1}
    assert counts(api, q="holiday") == {"fixed_deposits": 1}
    assert counts(api, since="2024-01-16", until="2024-01-16") == {"stocks": 1, "etfs": 1}
    assert counts(api, lowest="50000") == {"fixed_deposits": 1, "other_assets": 1}

    [fund_sale] = rows(api, "/transactions", txn_type="SELL")
    assert fund_sale["amount"] == "500.00"
    assert [item["name"] for item in rows(api, "/stocks/transactions", kind="ETF")] == ["Nifty 50 ETF"]
    assert [item["symbol"] for item in rows(api, "/stocks/transactions", kind="STOCK", q="acme")] == [ACME]
    assert rows(api, "/stocks/transactions", kind="STOCK", txn_type="SELL") == []


def test_the_history_of_one_fund_is_the_latest_first_and_tells_sip_purchases_apart(api, fund, make_fund, buy, two):
    make_fund(200, "Another Fund - Direct Plan - Growth", nav="10")
    write_navs(200, {"2024-01-01": "10", "2024-01-31": "10"})
    plan = {"amount": "700", "interval_count": 1, "interval_unit": "WEEK"}
    plan |= {"start_date": "2024-01-03", "end_date": "2024-01-12"}
    for scheme_code in (100, 200):
        assert api.post("/sips", json={**plan, "scheme_code": scheme_code}).status_code == 201
    buy(two[0], on="2024-01-02")
    buy(two[1], on="2024-01-15")
    buy(two[0], amount="300", txn_type="SELL", on="2024-01-08")

    def history(**asked):
        return [(item["txn_date"], item["txn_type"]) for item in rows(api, "/transactions", scheme_code=100, **asked)]

    sip = [("2024-01-10", "BUY"), ("2024-01-03", "BUY")]
    sale = ("2024-01-08", "SELL")
    assert history() == [("2024-01-15", "BUY"), sip[0], sale, sip[1], ("2024-01-02", "BUY")]
    assert history(by_sip=True) == sip
    assert history(by_sip=False, txn_type="BUY") == [("2024-01-15", "BUY"), ("2024-01-02", "BUY")]
    assert history(txn_type="SELL") == [sale]
    assert history(account_id=two[0]["id"], since="2024-01-05") == [sale]


def test_what_comes_out_of_a_deposit_is_listed_with_what_went_in(api, two):
    hdfc, icici = two
    old = {**FD, "name": "Old deposit", "start_date": "2023-01-10", "maturity_date": "2024-01-10", "payout": "4"}
    fd = add_investment(api, hdfc, "BANK_FD", old)
    closing = {"closed_on": "2024-01-10", "amount": "50000", "account_id": icici["id"]}
    assert api.put(f"/investments/{fd}/closing", json=closing).status_code == 204
    found = rows(api, "/investments/transactions", fixed_deposits=True)
    assert [item["what"] for item in found][-1] == "OPENING"
    assert {item["what"]: (item["direction"], item["removes"], item["account_name"]) for item in found} == {
        "OPENING": ("IN", "INVESTMENT", "HDFC Salary"),
        "INTEREST": ("OUT", None, "HDFC Salary"),
        "CLOSING": ("OUT", "CLOSING", "ICICI"),
    }
    assert [item["what"] for item in rows(api, "/investments/transactions", direction="IN")] == ["OPENING"]
    assert rows(api, "/investments/transactions", fixed_deposits=False) == []
    total = sum(D(item["amount"]) for item in found if item["what"] == "INTEREST")
    assert api.get(f"/investments/{fd}").json()["income"] == f"{total:.2f}"


def test_a_monthly_payment_is_listed_every_month_but_deleted_as_one(api, two):
    ppf = add_investment(api, two[0], "PPF", {"name": "PPF", "institution": "SBI", "start_date": "2023-01-02"})
    monthly = {"kind": "DEPOSIT", "entry_date": "2023-11-05", "amount": "500", "monthly": True}
    assert api.post(f"/investments/{ppf}/entries", json=monthly).status_code == 204
    found = rows(api, "/investments/transactions")
    assert [item["on"] for item in found] == ["2024-01-05", "2023-12-05", "2023-11-05"]
    assert len({item["entry_id"] for item in found}) == 1 and all(item["monthly"] for item in found)
    assert api.delete(f"/investments/{ppf}/entries/{found[0]['entry_id']}").status_code == 204
    assert rows(api, "/investments/transactions") == []


def test_long_lists_come_in_pages_and_only_the_users_own(api, other_api, two):
    rd = {**FD, "name": "RD", "amount": "100", "start_date": "2021-01-05", "maturity_date": "2025-01-05"}
    add_investment(api, two[0], "BANK_RD", rd)
    found = rows(api, "/investments/transactions")
    assert len(found) == 37 and {item["removes"] for item in found} == {"INVESTMENT"}
    assert [item["on"] for item in found] == sorted((item["on"] for item in found), reverse=True)
    assert other_api.get("/investments/transactions").json() == {"total": 0, "items": []}


# ---------- Deleting ----------


def everything_shown(api) -> dict:
    """What the pages show about accounts, spending, wealth and investments."""
    urls = [
        "/accounts",
        "/entries/spending",
        "/wealth",
        "/wealth/timeline",
        "/portfolio/summary",
        "/portfolio/holdings",
    ]
    urls += ["/portfolio/holdings", "/portfolio/allocation?by=asset_type", "/transactions/counts"]
    found = {}
    for url in urls:
        response = api.get(url)
        assert response.status_code == 200, f"{url}: {response.text}"
        found[url] = response.json()
    for account in found["/accounts"]:
        account.pop("last_used")  # the account of the newest transaction, which is only offered first in forms
    return found


def test_deleting_puts_every_figure_back(api, two, add_entry, buy, etf):
    hdfc, icici = two
    # Something of each kind that stays
    add_entry(hdfc, "300", payee="Swiggy")
    buy(hdfc)
    trade(api, account_id=hdfc["id"], trade_date="2024-01-16", price="24")
    trade(api, symbol=ETF, account_id=hdfc["id"], trade_date="2024-01-16")
    add_investment(api, hdfc, "BANK_FD", FD)
    ppf = add_investment(api, hdfc, "PPF", {"name": "PPF", "institution": "SBI", "start_date": "2023-01-02"})
    before = everything_shown(api)

    def entry(**fields):
        return f"/entries/{add_entry(hdfc, '700', **fields)['id']}"

    def deposit():
        body = {"kind": "DEPOSIT", "entry_date": "2024-01-15", "amount": "5000"}
        assert api.post(f"/investments/{ppf}/entries", json=body).status_code == 204
        [row] = rows(api, "/investments/transactions", q="ppf 5000")
        return f"/investments/{ppf}/entries/{row['entry_id']}"

    stock = {"account_id": icici["id"], "trade_date": "2024-01-17", "price": "24"}
    for add in (
        lambda: entry(payee="Amazon"),
        lambda: entry(kind="INCOME", payee="Refund"),
        lambda: entry(kind="TRANSFER", to_account_id=icici["id"]),
        lambda: f"/transactions/{buy(icici)['id']}",
        lambda: f"/transactions/{buy(icici, '400', 'SELL', '2024-01-31')['id']}",
        lambda: f"/stocks/transactions/{trade(api, **stock)['id']}",
        lambda: f"/stocks/transactions/{trade(api, symbol=ETF, **stock)['id']}",
        lambda: f"/investments/{add_investment(api, icici, 'BANK_FD', FD)}",
        deposit,
    ):
        url = add()
        changed = everything_shown(api)
        assert changed["/accounts"] != before["/accounts"], url
        assert api.delete(url).status_code == 204
        assert everything_shown(api) == before, url


def test_taking_back_a_closing_opens_the_deposit_again(api, two):
    fd = add_investment(api, two[0], "BANK_FD", FD)
    before = everything_shown(api)
    api.put(f"/investments/{fd}/closing", json={"closed_on": "2024-01-31", "amount": "50100"})
    assert everything_shown(api)["/accounts"] != before["/accounts"]
    assert api.delete(f"/investments/{fd}/closing").status_code == 204
    assert everything_shown(api) == before
