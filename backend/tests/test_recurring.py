"""Recurring payments: taken from an account on their days, once, whatever they go into. Today is 31 January 2024."""

from datetime import date

import pytest

from app.services import daily_service, recurring_service
from tests.helpers import D
from tests.test_wealth import FD, add_investment, add_loan, add_sip, attention, balance, fund, statement  # noqa: F401

PPF = {"name": "My PPF", "institution": "SBI", "start_date": "2023-01-02"}
RD = {
    "institution": "SBI",
    "amount": "1500",
    "start_date": "2023-12-20",
    "maturity_date": "2025-01-20",
    "rate": "6",
    "compounding": "4",
}


@pytest.fixture
def add(api):
    """₹500 for Netflix every month from 5 February on, unless told otherwise."""

    def send(account, expected=204, **fields):
        details = {
            "name": "Netflix",
            "amount": "500",
            "account_id": account["id"],
            "interval_count": 1,
            "interval_unit": "MONTH",
            "start_date": "2024-02-05",
            **fields,
        }
        response = api.post("/recurring", json=details)
        assert response.status_code == expected, response.text
        return found(api)[-1] if expected == 204 else response.json()["detail"]

    return send


@pytest.fixture
def run_on(db, set_today):
    """The daily job of another day."""

    def run(day: str) -> int:
        set_today(date.fromisoformat(day))
        return recurring_service.run_all(db)

    return run


def listed(api) -> dict:
    response = api.get("/recurring")
    assert response.status_code == 200, response.text
    return response.json()


def found(api, kind="PAYMENT") -> list[dict]:
    return [item for item in listed(api)["items"] if item["kind"] == kind]


def edit(api, item, expected=204, **fields):
    plan = item["plan"]
    details = {
        "name": item["name"],
        "amount": item["amount"],
        "account_id": item["account_id"],
        "start_date": item["next_date"],
        **{key: plan[key] for key in ("category_id", "note", "investment_id", "loan_id")},
        **{key: plan[key] for key in ("interval_count", "interval_unit", "repeat_on", "end_date")},
        **fields,
    }
    response = api.put(f"/recurring/{item['ref']}", json=details)
    assert response.status_code == expected, response.text
    return response.json()["detail"] if expected != 204 else None


def planned(api) -> list[tuple]:
    return [(item["kind"], item["name"], item["on"]) for item in api.get("/accounts/planned").json()["items"]]


# ---------- Only taken from the account ----------


def test_the_note_of_a_recurring_payment_is_offered_again(api, add_account, add):
    add(add_account(), note="Shared with Meera")
    assert api.get("/entries/notes?q=meera").json() == [{"note": "Shared with Meera"}]


def test_a_payment_is_taken_on_its_day_and_only_once(api, add_account, add, run_on):
    account = add_account()
    item = add(account)
    assert (item["next_date"], item["frequency"], item["status"]) == ("2024-02-05", "Every month", "ACTIVE")
    assert (item["account_name"], item["is_deducted"], item["into"]) == ("HDFC", True, None)
    assert balance(api, account) == 10000
    assert run_on("2024-02-04") == 0
    assert run_on("2024-02-05") == 1
    assert run_on("2024-02-05") == 0
    assert balance(api, account) == 9500
    assert run_on("2024-04-06") == 2  # the server was off for two months
    assert statement(api, account) == [(f"2024-0{month}-05", D(-500), "Netflix") for month in (4, 3, 2)]
    [entry] = api.get("/entries", params={"since": "2024-04-01"}).json()["items"]
    assert (entry["kind"], entry["source"], entry["category_name"]) == ("EXPENSE", "RECURRING", "Entertainment")
    line = api.get(f"/accounts/{account['id']}/statement").json()["items"][0]
    assert line["is_recurring"]
    assert found(api)[0]["plan"]["paid_count"] == 3


def test_a_deleted_payment_is_not_made_again(api, add_account, add, run_on):
    account = add_account()
    add(account)
    run_on("2024-02-05")
    [entry] = api.get("/entries").json()["items"]
    assert api.delete(f"/entries/{entry['id']}").status_code == 204
    assert run_on("2024-02-06") == 0
    assert balance(api, account) == 10000


def test_past_payments_are_counted_first_and_added_if_wanted(api, add_account, add):
    schedule = {"amount": "500", "interval_count": 1, "interval_unit": "MONTH", "start_date": "2023-10-31"}
    assert api.post("/recurring/preview", json=schedule).json() == {
        "frequency": "Every month",
        "past_count": 3,
        "past_amount": "1500.00",
        "next_date": "2024-01-31",
    }
    with_past, without = add_account("One"), add_account("Two")
    add(with_past, start_date="2023-10-31")
    add(without, start_date="2023-10-31", add_past=False)
    # Those from before the account's first day are recorded, but were in its opening balance already
    assert balance(api, with_past) == balance(api, without) == 9500
    counts = {item["account_name"]: item["plan"]["paid_count"] for item in found(api)}
    assert counts == {"One": 4, "Two": 1}


def test_the_last_day_of_a_month_stays_the_last_day(api, add_account, add, run_on):
    account = add_account()
    add(account, start_date="2024-01-31")
    run_on("2024-03-31")
    assert [line[0] for line in statement(api, account)] == ["2024-03-31", "2024-02-29", "2024-01-31"]


def test_an_end_date_or_a_number_of_payments_ends_it(api, add_account, add, run_on):
    account = add_account()
    add(account, installment_count=2)
    add(account, name="Gym", end_date="2024-02-20")
    assert run_on("2024-06-01") == 3
    assert {item["name"]: (item["status"], item["next_date"]) for item in found(api)} == {
        "Netflix": ("FINISHED", None),
        "Gym": ("FINISHED", None),
    }


def test_an_end_in_the_past_is_followed_from_the_start(api, add_account, add, run_on):
    account = add_account(opened_on="2023-01-01")
    item = add(account, start_date="2023-09-05", end_date="2023-11-20")
    assert [line[0] for line in statement(api, account)] == ["2023-11-05", "2023-10-05", "2023-09-05"]
    assert (item["status"], item["next_date"], item["plan"]["end_date"]) == ("FINISHED", None, "2023-11-20")
    assert run_on("2024-06-01") == 0
    assert planned(api) == []


def after(api, item, day):
    return api.get(f"/recurring/{item['ref']}/after", params={"day": day}).json()


@pytest.mark.parametrize("remove", [True, False])
def test_an_edit_can_end_it_in_the_past(api, add_account, add, run_on, remove):
    account = add_account(opened_on="2023-01-01")
    item = add(account, start_date="2023-11-05")
    assert after(api, item, "2023-11-30") == {"count": 2, "amount": "1000.00"}
    edit(api, item, end_date="2023-11-30", remove_later=remove)
    [ended] = found(api)
    assert (ended["status"], ended["next_date"], ended["plan"]["paid_count"]) == ("FINISHED", None, 1 if remove else 3)
    assert run_on("2024-06-01") == 0
    assert balance(api, account) == (9500 if remove else 8500)
    edit(api, ended, start_date="2024-06-01", name="Prime")  # still editable once it is over
    assert found(api)[0]["name"] == "Prime"
    edit(api, ended, start_date="2024-06-05", end_date=None)  # and it can go on, without paying for the gap
    assert found(api)[0]["next_date"] == "2024-06-05"


def test_an_end_that_cannot_be_right_is_refused(api, add_account, add):
    item = add(add_account(opened_on="2023-01-01"), start_date="2023-11-05")
    assert "first payment is on 05 Nov 2023" in edit(api, item, 422, end_date="2023-10-01")
    assert "before the next payment" in edit(api, item, 422, end_date="2023-12-01", interval_unit="WEEK")


def test_deposits_after_the_end_go_too(api, add_account, add):
    ppf = add_investment(api, None, "PPF", PPF)
    item = add(add_account(opened_on="2023-01-01"), start_date="2023-11-05", investment_id=ppf)
    assert after(api, item, "2023-12-31") == {"count": 1, "amount": "500.00"}
    edit(api, item, end_date="2023-12-31", remove_later=True)
    assert found(api)[0]["plan"]["paid_count"] == 2


def test_removed_payments_come_back_with_an_undo(api, add_account, add):
    account = add_account(opened_on="2023-01-01")
    edit(api, add(account, start_date="2023-11-05"), end_date="2023-11-30", remove_later=True)
    undo(api, "Changed the recurring payment Netflix")
    assert balance(api, account) == 8500
    assert found(api)[0]["next_date"] == "2024-02-05"


def test_pausing_skips_what_comes_up_meanwhile(api, add_account, add, run_on, set_today):
    account = add_account()
    item = add(account)
    url = f"/recurring/{item['ref']}/paused"
    assert api.put(url, json={"paused": True}).status_code == 204
    assert (found(api)[0]["status"], planned(api)) == ("PAUSED", [])
    assert run_on("2024-03-10") == 0
    assert api.put(url, json={"paused": False}).status_code == 204
    assert (found(api)[0]["next_date"], balance(api, account)) == ("2024-04-05", 10000)


def test_the_next_payment_can_be_skipped(api, add_account, add, run_on):
    item = add(add_account())
    assert api.post(f"/recurring/{item['ref']}/skip").status_code == 204
    assert found(api)[0]["next_date"] == "2024-03-05"
    assert run_on("2024-02-29") == 0


def test_an_edit_counts_from_the_next_payment(api, add_account, add, run_on):
    account = add_account()
    add(account, start_date="2024-01-31")
    run_on("2024-02-10")
    edit(api, found(api)[0], amount="650")  # its schedule is the same, so it stays on the 31st
    run_on("2024-03-31")
    assert [line[1] for line in statement(api, account)] == [D(-650), D(-650), D(-500)]
    assert found(api)[0]["next_date"] == "2024-04-30"

    assert "already paid on 31 Mar 2024" in edit(api, found(api)[0], 422, start_date="2024-03-31")
    assert "from today on" in edit(api, found(api)[0], 422, start_date="2024-03-01")
    edit(api, found(api)[0], start_date="2024-04-10", interval_unit="WEEK")
    assert (found(api)[0]["next_date"], found(api)[0]["frequency"]) == ("2024-04-10", "Every week on Wednesday")


def test_deleting_it_keeps_what_it_paid(api, add_account, add, run_on):
    account = add_account()
    item = add(account)
    run_on("2024-02-05")
    assert api.delete(f"/recurring/{item['ref']}").status_code == 204
    assert (found(api), balance(api, account)) == ([], 9500)
    assert run_on("2024-03-05") == 0


def test_an_account_that_was_closed_pays_nothing(api, add_account, add, run_on):
    account = add_account(balance="0")
    item = add(account)
    assert api.delete(f"/accounts/{account['id']}").status_code == 409  # it is in use
    api.put(f"/accounts/{account['id']}/closing")
    assert run_on("2024-02-05") == 0
    assert found(api)[0]["status"] == "PAUSED"
    assert api.put(f"/recurring/{item['ref']}/paused", json={"paused": False}).status_code == 409


# ---------- Going into something ----------


def test_money_for_an_investment_is_a_deposit_and_not_spending(api, add_account, add, run_on):
    account = add_account()
    ppf = add_investment(api, None, "PPF", PPF)
    item = add(account, name="PPF deposit", amount="2000", investment_id=ppf)
    assert (item["into"], item["plan"]["investment_id"], item["plan"]["category_id"]) == ("My PPF", ppf, None)
    run_on("2024-02-05")
    assert balance(api, account) == 8000
    assert statement(api, account) == [("2024-02-05", D(-2000), "Into My PPF")]
    assert api.get(f"/accounts/{account['id']}/statement").json()["items"][0]["is_recurring"]
    assert api.get(f"/investments/{ppf}").json()["invested"] == "2000.00"
    assert api.get("/entries").json()["total"] == 0
    assert api.get("/wealth").json()["month"]["spent"] == "0.00"


def test_an_investment_never_gets_the_same_deposit_twice(api, add_account, add, run_on):
    account = add_account()
    ppf = add_investment(api, account, "PPF", PPF)
    entry = {"kind": "DEPOSIT", "entry_date": "2024-01-10", "amount": "1000", "monthly": True}
    add(account, investment_id=ppf)
    response = api.post(f"/investments/{ppf}/entries", json=entry)
    assert (response.status_code, "already goes into My PPF" in response.text) == (409, True)
    api.delete(f"/recurring/{found(api)[0]['ref']}")
    assert api.post(f"/investments/{ppf}/entries", json=entry).status_code < 300
    assert "repeats every month" in add(account, 409, investment_id=ppf)
    assert [(item["name"], item["next_date"]) for item in found(api, "INSTALMENT")] == [("My PPF", "2024-02-10")]
    assert "INVESTMENT" not in [item["kind"] for item in api.get("/recurring/links").json()]


def test_a_fixed_deposit_takes_no_regular_payments(api, add_account, add):
    account = add_account()
    fd = add_investment(api, account)
    assert "doesn't take regular deposits" in add(account, 422, investment_id=fd)
    assert api.get("/recurring/links").json() == []


def test_a_closed_investment_pauses_its_payment(api, add_account, add, run_on):
    account = add_account()
    ppf = add_investment(api, None, "PPF", PPF)
    add(account, start_date="2024-01-31", investment_id=ppf)
    api.put(f"/investments/{ppf}/closing", json={"closed_on": "2024-01-31", "amount": "500"})
    assert run_on("2024-02-29") == 0
    assert found(api)[0]["status"] == "PAUSED"


def test_an_emi_is_listed_and_paid_once(api, add_account, add, run_on):
    account = add_account()
    add_loan(api, emi="8000", emi_day=3, account_id=account["id"])
    [emi] = found(api, "EMI")
    assert (emi["next_date"], emi["is_deducted"]) == ("2024-02-03", False)
    [link] = api.get("/recurring/links").json()
    assert (link["kind"], link["amount"]) == ("LOAN", "8000.00")
    add(account, name="Loan EMI", amount="8000", start_date="2024-02-03", loan_id=link["ref"])
    assert [(kind, on) for kind, _, on in planned(api)] == [("PAYMENT", "2024-02-03")]
    assert found(api, "EMI") == []
    assert listed(api)["month"] == "8000.00"
    assert "already paid" in add(account, 409, loan_id=link["ref"])
    run_on("2024-02-03")
    assert balance(api, account) == 2000


def test_sips_and_deposits_are_listed_and_take_their_money_once(api, add_account, add_sip, run_on):  # noqa: F811
    account = add_account()
    add_sip(account)
    rd = add_investment(api, account, "BANK_RD", RD)
    assert balance(api, account) == 7500  # the SIP of 10 January and the instalment of 20 January
    items = listed(api)["items"]
    assert [(item["kind"], item["next_date"], item["is_deducted"]) for item in items] == [
        ("SIP", "2024-02-05", True),
        ("INSTALMENT", "2024-02-20", True),
    ]
    links = {item["kind"]: item["ref"] for item in api.get("/recurring/links").json()}
    assert links == {"SIP": items[0]["ref"], "INSTALMENT": rd}
    assert run_on("2024-01-31") == 0
    assert balance(api, account) == 7500
    lines = api.get(f"/accounts/{account['id']}/statement").json()["items"]
    assert [line["is_recurring"] for line in lines] == [True, True]


# ---------- Around it ----------


def test_planned_payments_and_warnings_know_it(api, add_account, add, run_on):
    account = add_account(balance="300")
    add(account, start_date="2024-02-02")
    assert planned(api) == [("PAYMENT", "Netflix", "2024-02-02")]
    assert attention(api, "PAYMENT") == ["Your ₹500 payment for Netflix is due in 2 days and HDFC has ₹300."]

    draft = {"kind": "EXPENSE", "account_id": account["id"], "amount": "500", "entry_date": "2024-01-31", "payee": "N"}
    [warning] = [w for w in api.post("/entries/check", json=draft).json() if w["kind"] == "DUPLICATE"]
    assert "payment for Netflix on 02 Feb 2024 will be counted by itself" in warning["text"]
    run_on("2024-02-02")
    [warning] = [w for w in api.post("/entries/check", json=draft).json() if w["kind"] == "DUPLICATE"]
    assert "already counted: Netflix" in warning["text"]


def test_the_daily_job_pays_and_one_broken_plan_stops_nobody(api, db, add_account, add, set_today, monkeypatch):
    account = add_account()
    add(account, name="Broken")
    add(account)
    pay = recurring_service._pay

    def sometimes(db, plan, day):
        if plan.name == "Broken":
            raise RuntimeError
        pay(db, plan, day)

    monkeypatch.setattr(recurring_service, "_pay", sometimes)
    monkeypatch.setattr(daily_service, "refresh_navs", lambda db: 0)
    monkeypatch.setattr(daily_service.fund_service, "name_plans", lambda db: 0)
    monkeypatch.setattr(daily_service.fund_portfolio_service, "refresh", lambda db: 0)
    set_today(date(2024, 2, 5))
    daily_service.run()
    assert balance(api, account) == 9500


def test_nobody_reaches_the_payments_of_others(api, other_api, add_account, add):
    account = add_account()
    item = add(account)
    url = f"/recurring/{item['ref']}"
    body = {"name": "x", "amount": "1", "interval_count": 1, "interval_unit": "DAY", "start_date": "2024-02-05"}
    theirs = add_account(client=other_api)
    assert other_api.put(url, json={**body, "account_id": theirs["id"]}).status_code == 404
    assert other_api.put(f"{url}/paused", json={"paused": True}).status_code == 404
    assert other_api.post(f"{url}/skip").status_code == 404
    assert other_api.delete(url).status_code == 404
    assert other_api.post("/recurring", json={**body, "account_id": account["id"]}).status_code == 404
    assert listed(other_api)["items"] == []
    ppf = add_investment(api, None, "PPF", PPF)
    details = {**body, "account_id": theirs["id"], "investment_id": ppf}
    assert other_api.post("/recurring", json=details).status_code == 404


@pytest.mark.parametrize(
    ("fields", "status"),
    [
        ({"amount": "0"}, 422),
        ({"name": " "}, 422),
        ({"interval_count": 0}, 422),
        ({"end_date": "2024-02-01"}, 422),
        ({"start_date": "1995-01-01", "interval_unit": "DAY"}, 422),
        ({"start_date": "2023-01-01", "end_date": "2023-06-01", "add_past": False}, 422),
    ],
)
def test_what_cannot_be_right_is_refused(api, add_account, fields, status):
    account = add_account()
    details = {
        "name": "Rent",
        "amount": "500",
        "account_id": account["id"],
        "interval_count": 1,
        "interval_unit": "MONTH",
        "start_date": "2024-02-05",
        **fields,
    }
    assert api.post("/recurring", json=details).status_code == status
    assert listed(api)["total"] == 0


def test_a_statement_knows_a_recurring_payment_by_amount_and_date(api, add_account, add, db, run_on):
    """Banks write the name in their own way. Another day is another payment, also when it is only one day apart."""
    from app.models import Accounts, StatementLines
    from app.services import statement_sorter

    account = add_account()
    add(account)
    add(account, name="Rent", amount="700", start_date="2024-02-07")
    run_on("2024-02-06")
    owned = db.query(Accounts).one()
    lines = [
        StatementLines(line_date=date(2024, 2, 5), amount=D(-500), payee="NFLX DIGITAL", is_left_out=False),
        StatementLines(line_date=date(2024, 2, 7), amount=D(-700), payee="R KUMAR", is_left_out=False),
        StatementLines(line_date=date(2024, 2, 6), amount=D(-500), payee="SHOP", is_left_out=False),
    ]
    statement_sorter.mark_duplicates(db, owned.user_id, owned, lines)
    assert [line.same_as for line in lines] == [
        "Netflix, 05 Feb 2024",
        "Rent, which is added by itself, 07 Feb 2024",
        None,
    ]


# ---------- In the history of activity ----------


def undo(api, *titles) -> dict:
    ids = [item["id"] for item in api.get("/activity").json()["items"] if item["title"] in titles]
    check = api.post("/activity/undo/check", json={"ids": ids}).json()
    response = api.post("/activity/undo", json={"ids": ids, "later_count": check["later_count"]})
    return {**response.json(), "status": response.status_code}


def test_the_history_says_what_happened(api, add_account, add, run_on):
    item = add(add_account(), start_date="2024-01-05", add_past=True)
    assert api.post(f"/recurring/{item['ref']}/skip").status_code == 204
    edit(api, found(api)[0], amount="600")
    run_on("2024-03-05")
    assert [(item["title"], item["detail"], item["by_app"]) for item in api.get("/activity").json()["items"][:4]] == [
        ("Paid Netflix", "₹600 · 5 March 2024", True),
        ("Changed the recurring payment Netflix", "Changed: amount", False),
        ("Skipped a payment of Netflix", "₹500 · 5 February 2024", False),
        ("Set up the recurring payment Netflix", "₹500, every month · 1 payment recorded", False),
    ]


def test_undoing_a_plan_takes_back_what_the_daily_job_paid(api, add_account, add, run_on):
    account = add_account()
    before = balance(api, account)
    add(account)
    assert run_on("2024-03-05") == 2
    assert undo(api, "Set up the recurring payment Netflix")["status"] == 200
    assert (balance(api, account), found(api)) == (before, [])
    assert run_on("2024-04-05") == 0


def test_an_undo_never_makes_two_plans_pay_one_loan(api, add_account, add):
    account = add_account()
    add_loan(api, emi="8000", emi_day=3, account_id=account["id"])
    [loan] = api.get("/loans").json()
    first = add(account, loan_id=loan["id"])
    api.delete(f"/recurring/{first['ref']}")
    add(account, name="Car EMI", loan_id=loan["id"])
    done = undo(api, "Deleted the recurring payment Netflix")
    assert done["status"] == 409 and "same loan" in done["detail"]
    assert [item["name"] for item in found(api)] == ["Car EMI"]


def test_planned_and_recurring_payments_say_whose_logo_they_get(api, add_account, add, add_sip):  # noqa: F811
    account = add_account(bank="HDFC Bank")
    card = add_account("Zen", "900", type="CREDIT_CARD", bank="Kotak Mahindra Bank", statement_day=5, due_day=25)
    category = next(item for item in api.get("/categories").json() if item["name"] == "Rent")
    add(account, name="Flat", category_id=category["id"])
    add_sip(account)
    add_investment(api, account, "BANK_RD", RD)
    add_loan(api, emi="8000", emi_day=3, account_id=account["id"])
    items = {item["kind"]: item for item in api.get("/accounts/planned").json()["items"]}
    assert {kind: item["issuer"] for kind, item in items.items()} == {
        "PAYMENT": None,
        "SIP": "Test Mutual Fund",
        "INSTALMENT": "SBI",
        "EMI": "SBI",
        "CARD_BILL": "Kotak Mahindra Bank",
    }
    assert items["PAYMENT"]["category_id"] == category["id"]
    assert items["CARD_BILL"]["ref"] == card["id"]

    listed_as = {item["kind"]: item["issuer"] for item in listed(api)["items"]}
    assert listed_as == {"PAYMENT": None, "SIP": None, "INSTALMENT": "SBI", "EMI": "SBI"}
