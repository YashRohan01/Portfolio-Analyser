"""SIPs in stocks and ETFs, on Wednesday 31 January 2024.

ACME costs 100 until its 1:5 split on 15 January 2024, and 24 after it. Only whole shares are
bought, as many as the amount covers.
"""

from datetime import date, timedelta

import pytest
from sqlalchemy import func, select

from app.models import SIPS, FundHoldings, FundPortfolios, SipInstallments, StockPrices, Stocks, StockTransactions
from app.services import daily_service, kept_answers, sip_service, stock_price_service
from tests.helpers import TODAY, D, rows, write_navs
from tests.test_stocks import ACME, chart, chart_url, trade, weekdays, yahoo  # noqa: F401

DAYS = ("2023-11-10", "2023-12-10", "2024-01-10", "2024-02-10")


def plan(**changes):
    return {
        "symbol": ACME,
        "amount": "1040",
        "interval_count": 1,
        "interval_unit": "MONTH",
        "start_date": DAYS[0],
        "installment_count": len(DAYS),
        **changes,
    }


def create(api, expected=201, **changes) -> dict:
    response = api.post("/sips", json=plan(**changes))
    assert response.status_code == expected, response.text
    return response.json()


def past(api, sip) -> dict[str, dict]:
    return {item["date"]: item for item in rows(api, f"/sips/{sip['id']}/installments", upcoming=False)}


def change(api, sip, item, expected=200, **body):
    response = api.patch(f"/sips/{sip['id']}/installments/{item['id']}", json=body)
    assert response.status_code == expected, response.text
    return response.json()


def test_the_plan_shows_whole_shares_at_the_price_of_each_day(api):
    found = api.post("/sips/preview", json=plan()).json()
    shown = [(item["date"], item["nav_date"], item["nav"], item["units"]) for item in found["items"]]
    assert shown == [
        ("2024-01-10", "2024-01-10", "100.000000", "10.000000"),
        ("2023-12-10", "2023-12-11", "100.000000", "10.000000"),  # a Sunday
        ("2023-11-10", "2023-11-10", "100.000000", "10.000000"),
    ]


def test_picking_a_stock_stores_its_whole_price_history(api, db):
    api.post("/sips/preview", json=plan())
    first, last, count = db.execute(
        select(func.min(StockPrices.price_date), func.max(StockPrices.price_date), func.count())
    ).one()
    assert (first, last) == (date(2023, 1, 2), TODAY)
    assert count == len(weekdays(first, last))


def test_past_purchases_become_trades_and_the_split_counts(api):
    sip = create(api)
    assert (sip["kind"], sip["name"], sip["symbol"], sip["scheme_code"]) == ("STOCK", "Acme Limited", ACME, None)
    assert (sip["posted_count"], sip["next_date"]) == (3, "2024-02-10")
    # 30 shares for 3,000 are 150 at 24 since the split
    assert (sip["invested"], sip["units"], sip["value"]) == ("3000.00", "150.000000", "3600.00")
    trades = rows(api, "/stocks/transactions")
    assert [(item["trade_date"], item["quantity"], item["sip_id"]) for item in trades] == [
        ("2024-01-10", 10, sip["id"]),
        ("2023-12-11", 10, sip["id"]),
        ("2023-11-10", 10, sip["id"]),
    ]


def test_a_sip_buys_one_thing(api, make_fund):
    make_fund(100)
    assert api.post("/sips/preview", json=plan(scheme_code=100)).status_code == 422
    assert api.post("/sips/preview", json=plan(symbol=None)).status_code == 422


def test_an_amount_below_one_share_is_said_and_skipped(api):
    found = api.post("/sips/preview", json=plan(amount="10")).json()
    assert found["warning"] == "₹10 doesn't buy one share at ₹24. Enter a larger amount."
    assert found["items"][0]["note"] == "Not enough for one share"
    assert (found["selected"], found["selected_past"]) == (1, 0)
    sip = create(api, amount="40")
    assert {item["status"] for item in past(api, sip).values()} == {"SKIPPED"}
    asked = {"date": "2024-01-05"}
    response = api.post(f"/sips/{sip['id']}/installments", json=asked)
    assert (response.status_code, response.json()["detail"]) == (
        422,
        "₹40 doesn't buy one share at ₹100. Enter a larger amount.",
    )


def test_typed_shares_are_rounded_to_whole_ones(api):
    sip = create(api)
    item = past(api, sip)["2023-11-10"]
    assert "at least one share" in change(api, sip, item, 422, units="0.4")["detail"]
    change(api, sip, item, units="6.6", nav="98")
    after = past(api, sip)["2023-11-10"]
    assert (after["units"], after["nav"], after["amount"], after["nav_is_custom"]) == (
        "7.000000",
        "98.000000",
        "686.00",
        True,
    )


def test_skipping_and_bringing_back(api, db):
    sip = create(api)
    item = past(api, sip)["2023-11-10"]
    change(api, sip, item, skipped=True)
    assert db.scalar(select(func.count(StockTransactions.id))) == 2
    change(api, sip, past(api, sip)["2023-11-10"], skipped=False)
    # The amount is still the 1,040 of the plan, not the 1,000 that ten shares cost
    change(api, sip, past(api, sip)["2023-11-10"], nav="104")
    assert past(api, sip)["2023-11-10"]["units"] == "10.000000"


def test_a_sale_keeps_its_shares(api):
    sip = create(api)
    sale = trade(api, txn_type="SELL", trade_date="2024-01-31", quantity=150, price="24")
    answer = change(api, sip, past(api, sip)["2023-11-10"], 409, skipped=True)
    assert "would leave the sale" in answer["detail"]
    assert answer["in_the_way"] == {"id": sale["id"], "kind": "stocks", "on": "2024-01-31"}


def test_deleting_or_changing_the_trade_tells_the_sip(api, db):
    sip = create(api)
    newest, second, _ = rows(api, "/stocks/transactions")
    assert api.delete(f"/stocks/transactions/{newest['id']}").status_code == 204
    assert past(api, sip)["2024-01-10"]["status"] == "SKIPPED"
    sip_service.run_all(db)
    assert past(api, sip)["2024-01-10"]["status"] == "SKIPPED"
    body = {"symbol": ACME, "txn_type": "BUY", "trade_date": "2023-12-12", "quantity": 9, "price": "99"}
    assert api.put(f"/stocks/transactions/{second['id']}", json=body).status_code == 200
    assert past(api, sip)["2023-12-12"]["units"] == "9.000000"
    sale = {**body, "txn_type": "SELL"}
    assert api.put(f"/stocks/transactions/{second['id']}", json=sale).status_code == 422


def test_the_account_pays_and_the_statement_says_so(api, add_account):
    account = add_account()
    create(api, account_id=account["id"])
    assert D(api.get(f"/accounts/{account['id']}").json()["balance"]) == 9225  # it starts in January
    lines = api.get(f"/accounts/{account['id']}/statement").json()["items"]
    assert [item["label"] for item in lines] == ["Dividend from Acme Limited", "SIP in Acme Limited"]


@pytest.mark.parametrize("keep", [True, False])
def test_removing_the_plan(api, db, keep):
    sip = create(api)
    params = {"with_transactions": not keep}
    assert api.delete(f"/sips/{sip['id']}", params=params).status_code == 204
    assert db.scalar(select(func.count(SIPS.id))) == db.scalar(select(func.count(SipInstallments.id))) == 0
    assert db.scalar(select(func.count(StockTransactions.id))) == (3 if keep else 0)


def test_the_daily_job_fetches_the_price_and_buys(api, db, network, set_today):
    create(api, start_date="2024-02-01", installment_count=2)
    assert not db.scalar(select(func.count(StockTransactions.id)))
    day = date(2024, 2, 1)
    set_today(day)
    network.replace("GET", chart_url(), json=chart({TODAY: 24.0, day: 25.0}))
    assert stock_price_service.refresh_traded(db) == 1  # nobody has traded it, but it has a SIP
    assert sip_service.run_all(db) == 1
    txn = db.scalar(select(StockTransactions))
    assert (txn.trade_date, txn.quantity, txn.price) == (day, 41, 25)


def test_navs_are_not_asked_for_a_stock(api, db):
    create(api)
    assert daily_service.refresh_navs(db) == 0


def test_old_prices_are_caught_up_before_planning(api, db, network, set_today):
    trade(api)
    stock = db.scalar(select(Stocks))
    stock.checked_at -= timedelta(days=1)
    db.commit()
    day = date(2024, 2, 1)
    set_today(day)
    network.replace("GET", chart_url(), json=chart({TODAY: 24.0, day: 25.0}))
    found = api.post("/sips/preview", json=plan(start_date="2024-02-01", installment_count=1)).json()
    assert found["items"][0]["nav"] == "25.000000"


def test_graphs_and_upcoming_payments_include_it(api, make_fund):
    sip = create(api)
    timeline = api.get("/portfolio/sips/timeline", params={"sip_id": sip["id"]}).json()
    assert timeline["points"][-1]["value"] == 3600
    # All of the money on the first day would have bought the same shares
    assert timeline["points"][-1]["benchmarks"]["LUMP_SUM"] == 3600
    assert [line["name"] for line in api.get("/portfolio/sips/timeline/by-holding").json()] == ["Acme Limited"]
    assert api.get("/portfolio/upcoming").json()["items"][0]["name"] == "Acme Limited"
    assert api.get("/sips").json()["any_bought"] is True


def test_an_etf_says_so(api, network):
    network.get(chart_url("ACMEETF.NS"), json=chart({date(2023, 1, 2): 10.0, TODAY: 10.0}, instrumentType="ETF"))
    sip = create(api, symbol="ACMEETF.NS", start_date="2024-01-31", installment_count=1)
    assert (sip["kind"], sip["posted_count"], sip["units"]) == ("ETF", 1, "104.000000")


def test_each_kind_can_be_looked_at_alone(api, network, make_fund):
    network.get(chart_url("ACMEETF.NS"), json=chart({date(2023, 1, 2): 10.0, TODAY: 10.0}, instrumentType="ETF"))
    make_fund(100, nav="20", on=TODAY)
    write_navs(100, {"2024-01-30": "20", "2024-01-31": "20"})
    once = {"start_date": "2024-01-30", "installment_count": 1}
    stock, etf = create(api, **once), create(api, symbol="ACMEETF.NS", **once)
    fund = create(api, symbol=None, scheme_code=100, amount="5000", **once)
    for kind, sip in (("STOCK", stock), ("ETF", etf), ("FUND", fund)):
        found = api.get("/sips", params={"kind": kind}).json()
        assert ([item["id"] for item in found["items"]], found["total"], found["any_bought"]) == ([sip["id"]], 1, True)
        lines = api.get("/portfolio/sips/timeline/by-holding", params={"kind": kind}).json()
        assert [line["ref"] for line in lines] == [sip["id"]]
        timeline = api.get("/portfolio/sips/timeline", params={"kind": kind}).json()
        assert timeline["points"][-1]["value"] == pytest.approx(float(sip["value"]))
    assert api.get("/sips").json()["total"] == 3
    assert api.get("/sips", params={"kind": "GOLD"}).status_code == 422


def test_a_kind_without_a_sip_is_empty(api):
    create(api)
    found = api.get("/sips", params={"kind": "ETF"}).json()
    assert (found["total"], found["items"], found["any_bought"]) == (0, [], False)
    assert api.get("/portfolio/sips/timeline", params={"kind": "ETF"}).json()["points"] == []


def test_an_amount_never_buys_more_than_it_covers(api):
    found = api.post("/sips/preview", json=plan(amount="1060")).json()
    assert found["items"][0]["units"] == "10.000000"  # 1,100 would be too much
    assert past(api, create(api, amount="1060"))["2023-11-10"]["amount"] == "1000.00"
    for amount, count in (("299.99", "2.000000"), ("300", "3.000000"), ("300.01", "3.000000")):
        assert api.post("/sips/preview", json=plan(amount=amount)).json()["items"][0]["units"] == count


def test_typed_units_cannot_cost_more_than_the_amount(api):
    edited = {"sequence": 0, "date": "2023-11-10", "selected": True, "units": "3"}
    refused = create(api, 422, amount="299.9", changed=[edited])["detail"]
    assert refused == "3 at ₹100 on 10 Nov 2023 cost more than ₹299.90. Enter fewer units or a larger amount."
    sip = create(api, amount="299.9", changed=[{**edited, "amount": "300"}])
    bought = past(api, sip)
    assert (bought["2023-11-10"]["units"], bought["2023-12-10"]["units"]) == ("3.000000", "2.000000")
    assert "cost more" in change(api, sip, bought["2023-12-10"], 422, units="3")["detail"]


def test_units_typed_for_later_are_cut_down_if_the_price_has_risen(api, db, set_today, network):
    sip = create(api, amount="100")
    [later] = rows(api, f"/sips/{sip['id']}/installments", upcoming=True)
    change(api, sip, later, units="4")  # 96 at the latest price
    day = date(2024, 2, 12)
    set_today(day)
    network.replace("GET", chart_url(), json=chart({TODAY: 24.0, day: 30.0}))
    db.query(Stocks).update({"checked_at": None})
    db.commit()
    sip_service.run_all(db)
    assert past(api, sip)["2024-02-10"]["units"] == "3.000000"


def test_purchases_from_the_old_rounding_stay_until_they_are_changed(api, db):
    sip = create(api, amount="1060")
    trade_of_old = db.scalar(select(StockTransactions).order_by(StockTransactions.trade_date))
    trade_of_old.quantity = 11
    db.commit()
    sip_service.run_all(db)
    item = past(api, sip)["2023-11-10"]
    assert item["units"] == "11.000000"
    change(api, sip, item, nav=None)
    assert past(api, sip)["2023-11-10"]["units"] == "10.000000"


def test_a_sip_says_when_its_amount_buys_nothing_any_more(api):
    assert create(api)["warning"] is None
    assert create(api, amount="20")["warning"] == "₹20 doesn't buy one share at ₹24. Enter a larger amount."


# ---------- The same quantity each time ----------


def by_quantity(**changes):
    return {"amount": None, "quantity": "2.5", **changes}


def test_a_quantity_of_shares_is_rounded_and_bought_at_any_price(api):
    found = api.post("/sips/preview", json=plan(**by_quantity())).json()
    assert (found["quantity"], found["items"][0]["units"], found["warning"]) == ("3.000000", "3.000000", None)
    assert found["past_amount"] == "900.00"
    sip = create(api, **by_quantity())
    # Three shares a month at 100. The next three are estimated at the latest price, 24.
    assert (sip["quantity"], sip["amount"], sip["invested"]) == ("3.000000", "72.00", "900.00")
    coming = rows(api, f"/sips/{sip['id']}/installments", upcoming=True)[0]
    assert (coming["amount"], coming["units"], coming["is_estimate"]) == ("72.00", "3.000000", True)
    assert past(api, sip)["2023-11-10"]["is_estimate"] is False
    assert "at least one share" in create(api, 422, **by_quantity(quantity="0.2"))["detail"]


def test_a_quantity_is_said_to_be_an_estimate_everywhere(api, add_account):
    account = add_account()
    create(api, account_id=account["id"], **by_quantity(start_date="2024-02-02"))
    planned = api.get("/accounts/planned").json()["items"][0]
    assert (planned["amount"], planned["is_estimate"]) == ("72.00", True)
    assert api.get("/portfolio/upcoming").json()["items"][0]["is_estimate"] is True
    assert "Your SIP in Acme Limited for about ₹72 is due in 2 days." in str(api.get("/wealth").json()["attention"])


def test_a_new_price_keeps_the_quantity_and_a_typed_amount_replaces_it(api):
    sip = create(api, **by_quantity())
    change(api, sip, past(api, sip)["2023-11-10"], nav="50")
    item = past(api, sip)["2023-11-10"]
    assert (item["units"], item["amount"]) == ("3.000000", "150.00")
    change(api, sip, item, amount="400")
    item = past(api, sip)["2023-11-10"]
    assert (item["units"], item["amount"]) == ("8.000000", "400.00")


def test_the_isin_of_a_company_is_known_wherever_it_needs_a_logo(api, db, add_account):
    def known():
        [acme, *others] = api.get("/stocks/search", params={"q": "acme"}).json()
        planned = api.get("/accounts/planned").json()["items"][0]
        assert planned["issuer"] == planned["name"] == acme["name"]
        assert {item["isin"] for item in others if item["kind"] == "ETF"} == {None}
        recurring = api.get("/recurring").json()["items"][0]
        page = api.get(f"/stocks/{ACME}/details").json()
        return {acme["isin"], planned["isin"], recurring["isin"], page["stock"]["isin"]}

    create(api, account_id=add_account()["id"])
    assert known() == {None}
    portfolio = FundPortfolios(source_id="a", name="Alpha", month="2023-12", mark="1", assets={}, market_cap={})
    db.add(portfolio)
    db.flush()
    name = api.get("/stocks/search", params={"q": "acme"}).json()[0]["name"].upper().replace("LIMITED", "Ltd.")
    for position, (asset, isin) in enumerate([("Debt", "BOND"), ("Equity", "INE1"), ("Equity", None)]):
        db.add(FundHoldings(portfolio_id=portfolio.id, position=position, name=name, isin=isin, asset=asset, weight=1))
    db.commit()
    kept_answers.prices_changed()  # as fund_portfolio_service does when it saves one
    assert known() == {"INE1"}
