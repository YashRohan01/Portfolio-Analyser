"""The history of what a user did, and taking parts of it back."""

from datetime import date

import pytest
from sqlalchemy import func, select, text

from app.db.base import Base
from app.db.session import engine
from app.models import SIPS, Activities, ActivityChanges, Categories, Holdings, SipInstallments, Transactions
from app.services import activity_words, sip_service
from app.services.rate_limiter import entry_throttle
from tests.helpers import rows, weekday_navs, write_navs

# Rows of a user that stay out of the history, and why
NOT_TRACKED = {
    "activities": "the history itself",
    "activity_changes": "the history itself",
    "holdings": "worked out from the transactions",
    "users": "the login",
    "data_versions": "a count of the changes",
    "refresh_tokens": "the login",
    "families": "belongs to several people",
    "family_members": "belongs to several people",
    "family_invites": "belongs to several people",
    "voice_requests": "what was heard, not what was saved",
}
SHARED = {
    "mutual_funds",
    "fund_portfolios",
    "fund_portfolio_links",
    "fund_holdings",
    "stocks",
    "stock_prices",
    "stock_events",
    "world_prices",
}


def tracked() -> set[str]:
    query = "SELECT tgrelid::regclass::text FROM pg_trigger WHERE tgname = 'record_activity'"
    with engine.connect() as connection:
        return set(connection.scalars(text(query)))


@pytest.fixture
def snapshot(db):
    """Every row of every user, to compare before and after."""

    def take() -> dict[str, list]:
        db.rollback()
        names = [*sorted(tracked()), "holdings"]
        result = {name: db.scalars(text(f"SELECT to_jsonb(t) FROM {name} t ORDER BY 1")).all() for name in names}
        for row in result["holdings"]:  # when it was worked out, and by which row
            del row["updated_at"], row["id"]
        # A fund that isn't held any more keeps an empty summary
        result["holdings"] = sorted((r for r in result["holdings"] if r["total_units"]), key=str)
        return result

    return take


@pytest.fixture
def fund(make_fund):
    make_fund()
    write_navs(100, weekday_navs(date(2023, 10, 2), date(2024, 1, 31), step=1))


@pytest.fixture
def trade(api, fund):
    def make(txn_type="BUY", on="2024-01-10", **fields) -> dict:
        size = {} if "units" in fields else {"amount": "1000"}
        details = {"scheme_code": 100, "txn_type": txn_type, "txn_date": on, **size, **fields}
        response = api.post("/transactions", json=details)
        assert response.status_code == 201, response.text
        return response.json()

    return make


@pytest.fixture
def history(api):
    return lambda **filters: rows(api, "/activity", **filters)


@pytest.fixture
def undo(api):
    """Undo these after looking at what goes with them, as the page does."""

    def run(*activities: dict) -> dict:
        ids = [item["id"] for item in activities]
        plan = api.post("/activity/undo/check", json={"ids": ids})
        assert plan.status_code == 200, plan.text
        assert plan.json()["problem"] is None
        done = api.post("/activity/undo", json={"ids": ids, "later_count": plan.json()["later_count"]})
        assert done.status_code == 200, done.text
        return done.json()

    return run


def plan_sip(api, **fields) -> dict:
    plan = {"scheme_code": 100, "amount": "500", "interval_count": 1, "interval_unit": "MONTH"}
    response = api.post("/sips", json={**plan, "start_date": "2023-11-06", **fields})
    assert response.status_code == 201, response.text
    return response.json()


# ---------- Where it happened ----------


PAGES = {"SIP": "sips", "ASSET": "investments", "ACCOUNT": "accounts", "GOAL": "goals", "STATEMENT": "statements"}


def test_a_transaction_leads_to_where_it_happened(api, trade, history, add_account, add_entry):
    bought = trade()
    hdfc = add_account()
    spent = add_entry(hdfc, "250", payee="Tea Stall")
    [tea, account, purchase] = [item["place"] for item in history()]
    assert purchase == {"page": "FUND", "ref": "100", "show": bought["id"], "on": "2024-01-10"}
    assert account == {"page": "ACCOUNT", "ref": hdfc["id"], "show": None, "on": None}
    assert tea == {"page": "PAYMENTS", "ref": None, "show": spent["id"], "on": "2024-01-31"}


def test_it_leads_to_the_day_the_transaction_is_on_now(api, trade, history):
    bought = trade()
    moved = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2024-01-11", "amount": "1000"}
    assert api.put(f"/transactions/{bought['id']}", json=moved).status_code == 200
    assert [item["place"]["on"] for item in history()] == ["2024-01-11", "2024-01-11"]


def test_what_is_gone_leads_to_what_it_belonged_to(api, trade, history, undo, add_account, add_entry):
    api.delete(f"/transactions/{trade()['id']}")
    assert [item["place"] for item in history()] == [{"page": "FUND", "ref": "100", "show": None, "on": None}] * 2
    hdfc = add_account()
    api.delete(f"/entries/{add_entry(hdfc, '250')['id']}")
    assert history()[0]["place"] == {"page": "ACCOUNT", "ref": hdfc["id"], "show": None, "on": None}
    undo(next(item for item in history() if item["about"] == "ACCOUNT"))
    assert [item["place"] for item in history()][:4] == [None] * 4  # the undo, and all three that went with it


def test_every_place_can_be_opened(api, fund, add_account, add_entry):
    seen = set()
    for action in everything_a_user_can_do(api, add_account, add_entry):
        entry_throttle.reset()
        action()
        place = api.get("/activity").json()["items"][0]["place"]
        if place and place["page"] in PAGES:
            assert api.get(f"/{PAGES[place['page']]}/{place['ref']}").status_code == 200, place
        seen.add(place and place["page"])
    assert seen >= {"FUND", "PAYMENTS", "LOANS", "RECURRING", "CATEGORIES", *PAGES}


# ---------- What is recorded ----------


def test_every_table_is_tracked_or_left_out_on_purpose():
    """A new table with rows of a user needs SELECT track_activity('its_name') in its migration, and words."""
    assert set(Base.metadata.tables) == tracked() | NOT_TRACKED.keys() | SHARED
    assert set(activity_words.INVESTMENTS + activity_words.MONEY) == tracked()
    assert activity_words.WORDS.keys() | {"statement_lines"} == tracked()


def test_actions_are_listed_newest_first_in_words(api, trade, history, add_account, add_entry):
    trade()
    hdfc = add_account(low_balance="500")
    add_entry(hdfc, "250", payee="Tea Stall")
    api.delete(f"/transactions/{trade('SELL', '2024-01-17')['id']}")
    assert [(item["title"], item["detail"]) for item in history()] == [
        ("Deleted a sale of Test Flexi Cap Fund - Direct Plan - Growth", "₹1,000 · 17 January 2024"),
        ("Sold Test Flexi Cap Fund - Direct Plan - Growth", "₹1,000 · 17 January 2024"),
        ("Added an expense: Tea Stall", "₹250 · 31 January 2024"),
        ("Added the account HDFC", None),
        ("Bought Test Flexi Cap Fund - Direct Plan - Growth", "₹1,000 · 10 January 2024"),
    ]
    assert all(item["can_undo"] and not item["by_app"] for item in history())


def test_reading_and_refused_changes_leave_no_trace(api, trade, history):
    trade()
    api.get("/transactions")
    refused = {"scheme_code": 100, "txn_type": "SELL", "txn_date": "2024-01-11", "units": "99999"}
    assert api.post("/transactions", json=refused).status_code == 409
    assert api.post("/sips/preview", json={"scheme_code": 100, "amount": "1", "start_date": "2024-01-01"}).status_code
    assert len(history()) == 1


def test_an_edit_says_what_changed(api, trade, history, add_account):
    bought = trade()
    change = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2024-01-11", "amount": "2000"}
    assert api.put(f"/transactions/{bought['id']}", json=change).status_code == 200
    hdfc = add_account()
    details = {"type": "SAVINGS", "opening_balance": "10000", "opened_on": "2024-01-01"}
    api.put(f"/accounts/{hdfc['id']}", json={**details, "name": "HDFC Salary", "low_balance": "900"})
    account, _, transaction, _ = history()
    assert transaction["title"] == "Changed a purchase of Test Flexi Cap Fund - Direct Plan - Growth"
    assert transaction["detail"] == "₹1,000 · 10 January 2024 · Changed: amount, units, NAV and date"
    assert (account["title"], account["detail"]) == ("Changed the account HDFC", "Changed: name and low balance")


def test_a_new_time_and_showing_the_credit_left_are_named(api, history, add_account, add_entry):
    card = {"type": "CREDIT_CARD", "opening_balance": "0", "opened_on": "2024-01-01", "credit_limit": "50000"}
    regalia = add_account("Regalia", "0", type="CREDIT_CARD", credit_limit="50000")
    api.put(f"/accounts/{regalia['id']}", json={**card, "name": "Regalia", "card_shows": "LEFT"})
    entry = {"kind": "EXPENSE", "account_id": regalia["id"], "amount": "100", "entry_date": "2024-01-30"}
    tea = add_entry(regalia, entry_date="2024-01-30", entry_time="08:15")
    assert api.put(f"/entries/{tea['id']}", json={**entry, "entry_time": "09:30"}).status_code == 200
    changed, _, shown, _ = history()
    assert changed["detail"] == "₹100 · 30 January 2024 · Changed: time"
    assert shown["detail"] == "Changed: owed or credit left"


def test_areas_split_the_history(trade, history, add_account):
    trade()
    add_account()
    assert [item["about"] for item in history(area="INVESTMENTS")] == ["FUND"]
    assert [item["about"] for item in history(area="MONEY")] == ["ACCOUNT"]


def test_the_first_expense_does_not_own_the_list_of_categories(db, history, undo, add_account, add_entry):
    add_entry(add_account(), payee="Swiggy")
    before = db.scalar(select(func.count(Categories.id)))
    assert before > 20
    undo(history()[0])
    db.rollback()
    assert db.scalar(select(func.count(Categories.id))) == before


# ---------- Undoing ----------


def test_experiments_on_a_holding_leave_it_as_it_was(api, trade, history, undo, snapshot):
    trade(on="2023-12-01", amount="5000")
    before, holding = snapshot(), api.get("/portfolio/holdings").json()
    trade(amount="900")
    bought = trade(on="2024-01-12", amount="700")
    trade("SELL", "2024-01-15", units="20")
    change = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2024-01-16", "amount": "750"}
    assert api.put(f"/transactions/{bought['id']}", json=change).status_code == 200
    assert snapshot() != before
    assert undo(*history()[:4])["count"] == 4
    assert snapshot() == before
    assert api.get("/portfolio/holdings").json() == holding


def test_undone_actions_stay_in_the_list_and_cannot_be_undone_twice(api, trade, history, undo):
    trade()
    undo(history()[0])
    undone, bought = history()
    assert (undone["title"], undone["detail"]) == ("Undid 1 action", bought["title"])
    assert undone["can_put_back"] and not undone["can_undo"]
    assert bought["undone_on"] == undone["on"] and not bought["can_undo"]
    again = api.post("/activity/undo", json={"ids": [bought["id"]]})
    assert (again.status_code, again.json()["detail"]) == (409, "Some of this is undone already. Reload the page.")
    assert api.post("/activity/undo", json={"ids": [undone["id"]]}).status_code == 409


def test_an_undo_can_be_put_back_and_undone_again(api, trade, history, undo, snapshot):
    before = snapshot()
    trade()
    trade(on="2024-01-12")
    after = snapshot()
    for _ in range(2):
        done = undo(*[item for item in history() if item["can_undo"]])
        assert snapshot() == before
        back = api.post(f"/activity/{done['id']}/put-back")
        assert back.json()["count"] == 2
        assert snapshot() == after
        assert api.post(f"/activity/{done['id']}/put-back").status_code == 409
    assert history()[0]["title"] == "Put back 2 actions"
    assert api.post(f"/activity/{history()[-1]['id']}/put-back").status_code == 409


def test_what_builds_on_it_is_named_first_and_goes_with_it(api, history, snapshot, add_account, add_entry):
    before = snapshot()
    hdfc = add_account()
    icici = add_account("ICICI")
    tea = add_entry(hdfc, payee="Tea Stall")
    add_entry(icici, payee="Rent")
    details = {"kind": "EXPENSE", "account_id": hdfc["id"], "amount": "30", "entry_date": "2024-01-30", "payee": "Tea"}
    assert api.put(f"/entries/{tea['id']}", json=details).status_code == 200
    account = history()[-1]
    plan = api.post("/activity/undo/check", json={"ids": [account["id"]]}).json()
    assert plan["later_count"] == 2 and plan["problem"] is None
    assert [item["title"] for item in plan["later"]] == ["Changed an expense: Tea Stall", "Added an expense: Tea Stall"]
    unseen = api.post("/activity/undo", json={"ids": [account["id"]]})
    assert unseen.status_code == 409 and "since you looked" in unseen.json()["detail"]
    assert api.post("/activity/undo", json={"ids": [account["id"]], "later_count": 2}).json()["count"] == 3
    left = snapshot()
    assert [row["name"] for row in left["accounts"]] == ["ICICI"]
    assert [row["payee"] for row in left["account_entries"]] == ["Rent"]
    assert before["accounts"] == []


def test_later_changes_to_other_details_stay(api, history, undo, add_account):
    hdfc = add_account()
    details = {"type": "SAVINGS", "opening_balance": "10000", "opened_on": "2024-01-01"}
    api.put(f"/accounts/{hdfc['id']}", json={**details, "name": "Renamed"})
    api.put(f"/accounts/{hdfc['id']}", json={**details, "name": "Renamed", "low_balance": "750"})
    undo(history()[1])
    account = api.get(f"/accounts/{hdfc['id']}").json()
    assert (account["name"], account["low_balance"]) == ("HDFC", "750.00")


def test_a_sale_that_needs_the_purchase_stops_the_undo(api, trade, history, snapshot):
    trade()
    sale = trade("SELL", "2024-01-15", units="10")
    before = snapshot()
    ids = {"ids": [history()[1]["id"]]}
    plan = api.post("/activity/undo/check", json=ids).json()
    assert "short: it sells 10" in plan["problem"]
    assert plan["in_the_way"] == {"id": sale["id"], "kind": "funds", "on": "2024-01-15"}
    assert snapshot() == before
    assert api.post("/activity/undo", json=ids).status_code == 409
    assert snapshot() == before
    assert len(history()) == 2


def test_checking_changes_nothing(api, trade, history, snapshot, db):
    trade()
    before, seen = snapshot(), history()
    api.post("/activity/undo/check", json={"ids": [seen[0]["id"]]})
    assert (snapshot(), history()) == (before, seen)
    assert db.scalar(select(func.count(Activities.id))) == 1


def test_two_accounts_with_one_name_are_refused(api, history, add_account):
    hdfc = add_account()
    details = {"type": "SAVINGS", "opening_balance": "10000", "opened_on": "2024-01-01"}
    api.put(f"/accounts/{hdfc['id']}", json={**details, "name": "Old"})
    add_account()
    plan = api.post("/activity/undo/check", json={"ids": [history()[1]["id"]]}).json()
    assert plan["problem"] == "There would be two accounts called HDFC. Rename one first."


def test_a_name_that_is_taken_again_is_explained(api, history):
    category = next(item for item in api.get("/categories").json())
    rule = {"kind": "EXPENSE", "match": "KEYWORD", "text": "Acme", "category_id": category["id"]}
    first = api.post("/rules", json=rule).json()
    assert api.delete(f"/rules/{first['id']}").status_code == 204
    api.post("/rules", json=rule)
    plan = api.post("/activity/undo/check", json={"ids": [history()[1]["id"]]}).json()
    assert "same name or date" in plan["problem"]


def test_undoing_both_works_where_one_alone_does_not(api, history, undo):
    category = next(item for item in api.get("/categories").json())
    rule = {"kind": "EXPENSE", "match": "KEYWORD", "text": "Acme", "category_id": category["id"]}
    first = api.post("/rules", json=rule).json()
    api.delete(f"/rules/{first['id']}")
    api.post("/rules", json=rule)
    undo(*history()[:2])
    assert [item["id"] for item in api.get("/rules").json()["items"]] == [first["id"]]


# ---------- SIPs, also after the daily job ----------


def test_a_sip_and_its_purchases_go_and_come_back(api, fund, history, undo, snapshot):
    before = snapshot()
    plan_sip(api)
    after = snapshot()
    assert len(after["transactions"]) == 3
    assert history()[0]["title"] == "Set up a SIP in Test Flexi Cap Fund - Direct Plan - Growth"
    assert history()[0]["detail"] == "₹500, every month · 3 purchases recorded"
    done = undo(history()[0])
    assert snapshot() == before
    api.post(f"/activity/{done['id']}/put-back")
    assert snapshot() == after


def test_what_the_daily_job_bought_goes_with_its_sip(api, db, fund, history, undo, snapshot, set_today):
    before = snapshot()
    plan_sip(api)
    set_today(date(2024, 2, 7))
    write_navs(100, weekday_navs(date(2023, 10, 2), date(2024, 2, 6), step=1))
    assert sip_service.run_all(db) == 1
    bought, planned = history()
    assert bought["by_app"] and not bought["can_undo"]
    assert (bought["about"], bought["detail"]) == ("SIP", "1 purchase recorded")
    assert bought["title"] == "Your SIP bought Test Flexi Cap Fund - Direct Plan - Growth"
    assert api.post("/activity/undo/check", json={"ids": [bought["id"]]}).status_code == 409
    undo(planned)
    assert snapshot() == before


def test_a_new_schedule_is_undone_with_its_planned_purchases(api, fund, history, undo, snapshot):
    sip = plan_sip(api)
    before = snapshot()
    weekly = {"next_date": "2027-01-04", "interval_count": 1, "interval_unit": "WEEK"}
    assert api.patch(f"/sips/{sip['id']}", json={"schedule": weekly}).status_code == 200
    assert history()[0]["detail"] == "Changed: schedule"
    undo(history()[0])
    assert snapshot() == before


def test_planning_the_next_purchases_is_not_news(api, db, fund, history, set_today):
    plan_sip(api, start_date="2024-02-05")
    set_today(date(2024, 2, 2))
    planned = db.scalar(select(func.count(SipInstallments.id)))
    sip_service.run_all(db)
    set_today(date(2024, 2, 3))
    db.query(SipInstallments).filter(SipInstallments.purchase_date > date(2024, 12, 1)).delete()
    db.commit()
    sip_service.run_all(db)
    assert db.scalar(select(func.count(SipInstallments.id))) == planned
    assert db.scalar(select(func.count(Activities.id)).where(Activities.kind == "APP")) == 1
    assert len(history()) == 1


# ---------- Everything there is ----------


def everything_a_user_can_do(api, add_account, add_entry):
    """One of each kind of change, one after the other."""

    def ok(response):
        assert response.status_code < 300, response.text
        return response.json() if response.content else None

    details = {"type": "SAVINGS", "opening_balance": "10000", "opened_on": "2024-01-01"}
    yield lambda: add_account("HDFC")
    [hdfc] = accounts(api)
    yield lambda: add_account("ICICI", "0")
    icici = next(item for item in accounts(api) if item["name"] == "ICICI")
    yield lambda: ok(api.put(f"/accounts/{hdfc['id']}", json={**details, "name": "HDFC", "upi_ids": ["me@hdfc"]}))
    yield lambda: ok(api.post(f"/accounts/{hdfc['id']}/correction", json={"balance": "9000"}))
    yield lambda: ok(api.put(f"/accounts/{icici['id']}/closing"))
    yield lambda: ok(api.delete(f"/accounts/{icici['id']}/closing"))
    category = next(item for item in api.get("/categories").json())
    yield lambda: add_entry(hdfc, payee="Zzyzx")
    yield lambda: add_entry(hdfc, payee="Zzyzx", category_id=category["id"], remember="ALWAYS")
    timed = {"kind": "EXPENSE", "account_id": hdfc["id"], "amount": "100", "entry_date": "2024-01-31"}
    spent = next(item["id"] for item in api.get("/entries").json()["items"] if item["kind"] == "EXPENSE")
    yield lambda: ok(api.put(f"/entries/{spent}", json={**timed, "payee": "Zzyzx", "entry_time": "08:15"}))
    card = {**details, "type": "CREDIT_CARD", "name": "Regalia", "opening_balance": "0", "credit_limit": "50000"}
    yield lambda: ok(api.post("/accounts", json=card))
    regalia = next(item for item in accounts(api) if item["name"] == "Regalia")["id"]
    yield lambda: ok(api.put(f"/accounts/{regalia}", json={**card, "card_shows": "LEFT"}))
    yield lambda: add_entry(hdfc, kind="TRANSFER", to_account_id=icici["id"])
    entry = api.get("/entries").json()["items"][0]
    yield lambda: ok(api.delete(f"/entries/{entry['id']}"))
    rule = api.get("/rules").json()["items"][0]
    yield lambda: ok(api.delete(f"/rules/{rule['id']}"))
    new = {"kind": "EXPENSE", "name": "Falconry", "parent_id": None}
    yield lambda: ok(api.post("/categories", json=new))
    pets = next(item for item in api.get("/categories").json() if item["name"] == "Falconry")
    yield lambda: ok(api.patch(f"/categories/{pets['id']}", json={"name": "Hawks"}))
    yield lambda: ok(api.patch(f"/categories/{pets['id']}", json={"is_hidden": True}))
    loan = {"name": "Car", "emi": "8000", "emi_day": 3, "account_id": hdfc["id"]}
    yield lambda: ok(api.post("/loans", json={**loan, "owed": "90000", "on": "2024-01-01"}))
    car = api.get("/loans").json()[0]["id"]
    yield lambda: ok(api.put(f"/loans/{car}", json={**loan, "emi": "9000"}))
    yield lambda: ok(api.put(f"/loans/{car}/owed", json={"owed": "85000", "on": "2024-01-20"}))
    yield lambda: ok(api.put(f"/loans/{car}/owed", json={"owed": "84000", "on": "2024-01-20"}))
    rent = {"name": "Rent", "amount": "500", "account_id": hdfc["id"], "interval_count": 1, "interval_unit": "MONTH"}
    yield lambda: ok(api.post("/recurring", json={**rent, "start_date": "2024-01-05", "add_past": True}))
    paid = next(item for item in api.get("/recurring").json()["items"] if item["kind"] == "PAYMENT")
    plan = f"/recurring/{paid['ref']}"
    yield lambda: ok(api.put(plan, json={**rent, "start_date": "2024-02-09", "loan_id": car}))
    yield lambda: ok(api.post(f"{plan}/skip"))
    yield lambda: ok(api.put(f"{plan}/paused", json={"paused": True}))
    yield lambda: ok(api.put(f"{plan}/paused", json={"paused": False}))
    yield lambda: ok(api.delete(f"/loans/{car}"))
    yield lambda: ok(api.delete(plan))
    coin = {"bought_on": "2023-01-31", "quantity": "10", "price": "5500", "charges": "1650", "purity": "24K"}
    made, asset = [], {"type": "GOLD_COIN", "values": coin, "account_id": hdfc["id"]}
    yield lambda: made.append(ok(api.post("/investments", json=asset)))
    gold = made[0]["id"]
    sale = {"kind": "SELL", "entry_date": "2024-01-15", "quantity": "2", "price": "6000"}
    yield lambda: ok(api.post(f"/investments/{gold}/entries", json=sale))
    sold = api.get(f"/investments/{gold}/entries").json()["items"][0]["id"]
    yield lambda: ok(api.put(f"/investments/{gold}/entries/{sold}", json={**sale, "quantity": "3"}))
    yield lambda: ok(api.delete(f"/investments/{gold}/entries/{sold}"))
    yield lambda: ok(api.delete(f"/investments/{gold}"))
    bought = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2024-01-10", "amount": "1000.55"}
    yield lambda: ok(api.post("/transactions", json={**bought, "account_id": hdfc["id"]}))
    one = api.get("/transactions").json()["items"][0]["id"]
    yield lambda: ok(api.put(f"/transactions/{one}", json={**bought, "amount": "1234.56"}))
    yield lambda: plan_sip(api, account_id=hdfc["id"])
    sip = f"/sips/{api.get('/sips').json()['items'][0]['id']}"
    yield lambda: ok(api.patch(sip, json={"amount": "700"}))
    weekly = {"next_date": "2027-01-04", "interval_count": 1, "interval_unit": "WEEK"}
    yield lambda: ok(api.patch(sip, json={"schedule": weekly}))
    yield lambda: ok(api.patch(sip, json={"status": "PAUSED"}))
    yield lambda: ok(api.patch(sip, json={"status": "ACTIVE"}))
    past = [item for item in api.get(f"{sip}/installments").json()["items"] if item["status"] == "POSTED"]
    yield lambda: ok(api.patch(f"{sip}/installments/{past[0]['id']}", json={"amount": "999"}))
    yield lambda: ok(api.patch(f"{sip}/installments", json={"ids": [item["id"] for item in past], "nav": "33.3"}))
    yield lambda: ok(api.patch(f"{sip}/installments/{past[0]['id']}", json={"skipped": True}))
    yield lambda: ok(api.post(f"{sip}/installments", json={"date": "2024-01-17"}))
    from_sip = next(item for item in api.get("/transactions").json()["items"] if item["sip_id"])
    yield lambda: ok(api.delete(f"/transactions/{from_sip['id']}"))
    yield lambda: ok(api.delete(sip))
    yield lambda: plan_sip(api)
    second = f"/sips/{api.get('/sips').json()['items'][0]['id']}"
    yield lambda: ok(api.delete(second, params={"with_transactions": True}))
    goal = {"kind": "HOUSE", "name": "Flat", "target_amount": "900000", "target_date": "2030-01-01", "inflation": "6"}
    link = {"asset_type": "MUTUAL_FUND", "ref": "100", "share": "50"}
    yield lambda: plan_sip(api)
    yield lambda: ok(api.post("/goals", json={**goal, "links": [link]}))
    yield lambda: ok(api.delete("/portfolio/mutual-funds/100"))
    csv = "Date,Narration,Debit,Credit,Balance\n05/12/23,UPI/1/TEA STALL/x,20,,980\n06/12/23,UPI/2/ACME/x,,50,1030\n"
    file = {"file": ("dec.csv", csv.encode(), "text/csv")}
    yield lambda: ok(api.post("/statements", data={"account_id": icici["id"]}, files=file))
    read = f"/statements/{api.get('/statements').json()['items'][0]['id']}"
    yield lambda: ok(api.post(f"{read}/save", json={"start_here": True}))
    yield lambda: ok(api.delete(read))


def accounts(api) -> list[dict]:
    found = api.get("/accounts").json()
    return found["items"] if isinstance(found, dict) else found


def test_every_action_can_be_undone_exactly(api, fund, add_account, add_entry, history, undo, snapshot):
    """Each action is undone and put back at once, and at the end all of them are undone together."""
    start, titles = snapshot(), []
    for action in everything_a_user_can_do(api, add_account, add_entry):
        before = snapshot()
        entry_throttle.reset()
        action()
        after, [newest, *_] = snapshot(), api.get("/activity").json()["items"]
        assert after != before and newest["can_undo"], newest
        titles.append(newest["title"])
        done = undo(newest)
        assert snapshot() == before, newest["title"]
        assert api.post(f"/activity/{done['id']}/put-back").status_code == 200
        assert snapshot() == after, newest["title"]
    assert "Made a change" not in titles

    mine = [item for item in history() if item["can_undo"]]
    assert len(mine) == len(titles)
    undo(*mine)
    # The built-in categories were added when they were first needed, not by an action
    assert {**snapshot(), "categories": []} == {**start, "categories": []}


def test_choices_in_a_review_are_not_listed_but_a_remembered_payee_is(api, history, add_account):
    csv = "Date,Narration,Debit,Credit,Balance\n05/01/24,UPI/1/ZZYZX/x,20,,980\n06/01/24,UPI/2/ACME/x,,50,1030\n"
    file = {"file": ("jan.csv", csv.encode(), "text/csv")}
    account = add_account()
    read = f"/statements/{api.post('/statements', data={'account_id': account['id']}, files=file).json()['id']}"
    category = next(item for item in api.get("/categories").json())
    group = next(item for item in api.get(f"{read}/groups?part=ASK").json()["items"] if not item["is_in"])
    choice = {"part": "ASK", "key": group["key"], "is_in": False, "kind": "EXPENSE", "category_id": category["id"]}
    assert api.patch(f"{read}/lines", json={**choice, "kind": None, "is_left_out": True}).status_code == 200
    assert len(history()) == 2
    left_out = {**choice, "part": "LEFT_OUT", "is_left_out": False, "remember": True}
    assert api.patch(f"{read}/lines", json=left_out).status_code == 200
    assert "rule for" in history()[0]["title"]


# ---------- Other people ----------


def test_nobody_sees_or_undoes_the_activity_of_somebody_else(api, other_api, trade, history, snapshot):
    trade()
    before, mine = snapshot(), history()[0]["id"]
    assert other_api.get("/activity").json() == {"total": 0, "items": []}
    for path in ("/activity/undo/check", "/activity/undo"):
        assert other_api.post(path, json={"ids": [mine]}).status_code == 404
    assert other_api.post(f"/activity/{mine}/put-back").status_code == 404
    assert snapshot() == before


def test_a_mix_of_own_and_foreign_ids_is_refused_as_a_whole(api, other_api, trade, history, add_account, snapshot):
    trade()
    add_account(client=other_api)
    theirs = other_api.get("/activity").json()["items"][0]["id"]
    before = snapshot()
    ids = [history()[0]["id"], theirs]
    assert api.post("/activity/undo", json={"ids": ids}).status_code == 404
    assert snapshot() == before


def test_the_history_needs_a_login(client):
    assert client.get("/activity").status_code == 401
    assert client.post("/activity/undo", json={"ids": ["x"]}).status_code == 401


def test_at_most_a_hundred_at_once_and_at_least_one(api):
    assert api.post("/activity/undo", json={"ids": []}).status_code == 422
    assert api.post("/activity/undo", json={"ids": ["x"] * 101}).status_code == 422


# ---------- The database's part ----------


def test_changes_outside_a_request_are_not_recorded(db, user, fund):
    db.add(
        Transactions(
            user_id=user.id, scheme_code=100, txn_type="BUY", txn_date=date(2024, 1, 2), amount=1, nav=1, units=1
        )
    )
    db.commit()
    assert db.scalar(select(func.count(Activities.id))) == 0


def test_amounts_keep_every_digit(db, trade, history, undo, api):
    bought = trade(amount="97.29", units="0.123457", nav="788.024801")
    api.delete(f"/transactions/{bought['id']}")
    undo(history()[0])
    kept = db.scalar(select(Transactions))
    assert (str(kept.units), str(kept.nav)) == ("0.123457", "788.024801")
    assert str(db.scalar(select(Holdings.total_units))) == "0.123457"


def test_a_column_that_came_later_does_not_stand_in_the_way(db, trade, history, undo, api):
    """A row was recorded, and then an upgrade added a column that can't be empty."""
    api.delete(f"/transactions/{trade()['id']}")
    db.execute(text("UPDATE activity_changes SET old = old - 'nav_is_custom' || '{\"gone_column\": 1}'"))
    db.commit()
    undo(history()[0])
    assert db.scalar(select(Transactions.nav_is_custom)) is False


def test_what_a_sip_takes_along_is_recorded_too(db, api, fund, history):
    sip = plan_sip(api)
    planned = db.scalar(select(func.count(SipInstallments.id)))
    api.delete(f"/sips/{sip['id']}")
    assert db.scalar(select(func.count(SIPS.id))) == 0
    gone = select(func.count(ActivityChanges.id)).where(
        ActivityChanges.table_name == "sip_installments", ActivityChanges.op == "DELETE"
    )
    assert db.scalar(gone) == planned
    assert history()[0]["detail"] == "₹500 · its purchases stayed"
