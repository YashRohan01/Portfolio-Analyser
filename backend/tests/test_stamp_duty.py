"""Stamp duty on fund purchases, on Wednesday 31 January 2024. The fund has a NAV of 10 on every working day."""

from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import select, text

from alembic import command
from app.calculations import stamp_duty
from app.db.session import engine
from app.models import SipInstallments, Transactions
from app.services import sip_service
from tests.helpers import TODAY, D, weekday_navs, write_navs
from tests.test_migrations import CONFIG, old_database  # noqa: F401
from tests.test_sips import change_many, create, patch, patch_item, plan, preview, row, show

pytestmark = pytest.mark.usefixtures("with_stamp_duty")


@pytest.fixture(autouse=True)
def fund(make_fund, network):
    make_fund(100, "Alpha Fund", nav="10")
    write_navs(100, weekday_navs(date(2020, 1, 1), TODAY))
    network.get("https://api.mfapi.in/mf/100", json={"data": []})


def buy(api, expected=201, **fields):
    body = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2024-01-10", "amount": "3000", **fields}
    response = api.post("/transactions", json=body)
    assert response.status_code == expected, response.text
    return response.json()


def figures(item):
    return item["amount"], item["invested"], item["units"]


# ---------- The sums ----------


@pytest.mark.parametrize(
    ("paid", "duty"), [("3000", "0.15"), ("10000", "0.50"), ("100000", "5.00"), ("100", "0"), ("1000", "0.05")]
)
def test_duty_is_taken_out_of_what_is_paid(paid, duty):
    assert stamp_duty.within(D(paid), TODAY) == D(duty)


def test_duty_began_in_july_2020():
    assert stamp_duty.within(D(3000), date(2020, 6, 30)) == 0
    assert stamp_duty.within(D(3000), date(2020, 7, 1)) == D("0.15")


def test_adding_the_duty_and_taking_it_out_again_agree():
    for paise in [*range(1, 300_000, 7), 99_999_99, 123_456_789]:
        invested = Decimal(paise) / 100
        duty = stamp_duty.on_top(invested, TODAY)
        assert stamp_duty.within(invested + duty, TODAY) == duty


# ---------- One-off purchases ----------


def test_a_purchase_invests_what_is_left(api):
    assert figures(buy(api)) == ("3000.00", "2999.85", "299.985000")
    held = api.get("/portfolio/holdings").json()["items"][0]
    assert (held["invested"], held["value"], held["total_gain"]) == ("2999.85", "2999.85", "0.00")


def test_the_day_of_the_nav_decides(api):
    assert buy(api, txn_date="2020-06-30")["invested"] == "3000.00"
    assert buy(api, txn_date="2020-07-01")["invested"] == "2999.85"


def test_the_invested_amount_can_be_typed(api):
    typed = buy(api, invested="2999.50")
    assert figures(typed) == ("3000.00", "2999.50", "299.950000")
    assert figures(buy(api, invested="3000")) == ("3000.00", "3000.00", "300.000000")
    body = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2024-01-10", "amount": "3000"}
    assert api.put(f"/transactions/{typed['id']}", json=body).json()["invested"] == "2999.85"


def test_more_than_was_paid_is_refused(api):
    buy(api, invested="3000.01", expected=422)


def test_a_sale_pays_no_duty(api):
    buy(api)
    sale = buy(api, txn_type="SELL", txn_date="2024-01-20", amount="1000", invested="5")
    assert figures(sale) == ("1000.00", "1000.00", "100.000000")


# ---------- SIPs ----------


def test_a_sip_invests_what_is_left_and_the_account_pays_all(api, add_account):
    account = add_account(opened_on="2023-01-01", opening_balance="50000")
    sip = create(api, amount="3000")
    api.patch(f"/sips/{sip['id']}", json={"account_id": account["id"]})
    sip = show(api, sip["id"])
    assert figures(row(sip, "2023-11-10")) == ("3000.00", "2999.85", "299.985000")
    assert (sip["amount"], sip["invested"]) == ("3000.00", "8999.55")
    assert (row(sip, "2024-03-10")["amount"], row(sip, "2024-03-10")["invested"]) == ("3000.00", "2999.85")
    assert D(api.get(f"/accounts/{account['id']}").json()["balance"]) == 41000


def test_the_dates_to_check_show_the_units_that_are_bought(api):
    found = preview(api, amount="3000")
    assert (found["items"][0]["units"], found["past_amount"], found["past_invested"]) == (
        "299.985000",
        "9000.00",
        "8999.55",
    )


def test_the_invested_amount_of_a_date_can_be_typed_before_creating(api):
    sip = create(api, lambda dates: dates[0].update(invested="2999.80"), amount="3000")
    first = row(sip, "2023-11-10")
    assert (*figures(first), first["invested_is_custom"]) == ("3000.00", "2999.80", "299.980000", True)
    assert row(sip, "2023-12-10")["invested"] == "2999.85"


def test_more_than_the_sip_pays_is_refused(api):
    body = {**plan(amount="3000"), "changed": [{"sequence": 0, "date": "2023-11-10", "invested": "3001"}]}
    refused = api.post("/sips", json=body)
    assert (refused.status_code, "more than the ₹3,000 paid" in refused.json()["detail"]) == (422, True)


def test_correcting_a_purchase_and_going_back(api):
    sip = create(api, amount="3000")
    typed = patch_item(api, sip, "2023-11-10", invested="2999.70")
    assert figures(row(typed, "2023-11-10")) == ("3000.00", "2999.70", "299.970000")
    kept = patch_item(api, typed, "2023-11-10", nav="20")
    assert figures(row(kept, "2023-11-10")) == ("3000.00", "2999.70", "149.985000")
    back = patch_item(api, kept, "2023-11-10", invested=None, nav=None)
    assert figures(row(back, "2023-11-10")) == ("3000.00", "2999.85", "299.985000")
    larger = change_many(api, typed, ["2023-11-10"], amount="6000")
    assert figures(row(larger, "2023-11-10")) == ("6000.00", "5999.70", "599.970000")
    patch_item(api, sip, "2023-11-10", expected=422, invested="6001")


def test_a_typed_amount_for_later_survives_a_smaller_sip(api, db, set_today):
    sip = patch_item(api, create(api, amount="3000"), "2024-02-10", invested="2999.70")
    patch(api, sip, amount="2000")
    set_today(date(2024, 2, 12))
    write_navs(100, weekday_navs(date(2020, 1, 1), date(2024, 2, 12)))
    sip_service.run_all(db)
    assert figures(row(show(api, sip["id"]), "2024-02-10")) == ("3000.00", "2999.70", "299.970000")


def test_an_edit_on_the_transactions_page_is_kept_by_the_sip(api):
    sip = create(api, amount="3000")
    edit = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2023-11-10", "amount": "3000", "invested": "2999.90"}
    api.put(f"/transactions/{row(sip, '2023-11-10')['transaction_id']}", json=edit)
    again = patch_item(api, show(api, sip["id"]), "2023-11-10", nav="20")
    assert row(again, "2023-11-10")["invested"] == "2999.90"


def test_a_fixed_quantity_costs_the_duty_as_well(api):
    sip = create(api, amount=None, quantity="300")
    assert figures(row(sip, "2023-11-10")) == ("3000.15", "3000.00", "300.000000")
    assert row(sip, "2024-03-10")["amount"] == "3000.15"
    assert preview(api, amount=None, quantity="300")["past_amount"] == "9000.45"


# ---------- What was there before ----------


def test_older_purchases_stay_as_they_were_until_edited(api, db):
    sip = create(api, amount="3000")
    db.execute(text("UPDATE transactions SET charges = 0, units = 300"))
    db.commit()
    patch(api, sip, amount="4000")
    sip_service.run_all(db)
    sip = show(api, sip["id"])
    assert figures(row(sip, "2023-11-10")) == ("3000.00", "3000.00", "300.000000")
    edited = patch_item(api, sip, "2023-11-10", nav="20")
    assert figures(row(edited, "2023-11-10")) == ("3000.00", "2999.85", "149.992500")
    assert row(edited, "2023-12-10")["units"] == "300.000000"


def test_the_upgrade_changes_no_purchase(old_database):  # noqa: F811
    command.upgrade(CONFIG, "f3a4b5c6d7e8")
    with engine.begin() as connection:
        connection.execute(text("INSERT INTO users (id, email) VALUES (1, 'a@example.com')"))
        connection.execute(text("INSERT INTO mutual_funds (scheme_code) VALUES (100)"))
        connection.execute(
            text("""
                INSERT INTO transactions (user_id, scheme_code, txn_type, txn_date, amount, nav, units)
                VALUES (1, 100, 'BUY', '2024-01-10', 3000, 10, 300)
            """)
        )
    command.upgrade(CONFIG, "head")
    with engine.begin() as connection:
        kept = connection.execute(select(Transactions.amount, Transactions.charges, Transactions.units)).one()
        assert kept == (3000, 0, 300)
        assert connection.scalar(select(SipInstallments.custom_invested)) is None
