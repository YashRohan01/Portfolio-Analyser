"""New terms for several SIPs, recurring payments and EMIs at once, on Wednesday 31 January 2024."""

import pytest
from sqlalchemy import select

from app.models import SIPS, Loans, RecurringPayments
from tests.helpers import D
from tests.test_recurring import add, found, run_on  # noqa: F401
from tests.test_round_trips import trips  # noqa: F401
from tests.test_sips import create, fund, show  # noqa: F401


@pytest.fixture
def change(api):
    def send(*changes, expected=204, client=api, **more):
        response = client.post("/recurring/changes", json={"changes": list(changes), **more})
        assert response.status_code == expected, response.text
        return response.json()["detail"] if expected != 204 else None

    return send


@pytest.fixture
def loan(api, db):
    details = {"name": "Home loan", "lender": "SBI", "emi": "18000", "emi_day": 5, "owed": "900000", "on": "2024-01-31"}
    assert api.post("/loans", json=details).status_code == 204
    return api.get("/loans").json()[0]


def titles(api) -> list[str]:
    return [item["title"] for item in api.get("/activity").json()["items"]]


def test_sips_payments_and_emis_change_together(api, db, change, add_account, add, loan):  # noqa: F811
    first, second = create(api), create(api, amount="2000")
    netflix = add(add_account())
    change(
        {"sip_id": first["id"], "amount": "1500"},
        {"sip_id": second["id"], "amount": "2500"},
        {"recurring_id": netflix["ref"], "amount": "649"},
        {"loan_id": loan["id"], "amount": "20000"},
    )
    assert db.scalars(select(SIPS.amount).order_by(SIPS.id)).all() == [D(1500), D(2500)]
    assert db.scalar(select(RecurringPayments.amount)) == D(649)
    assert (db.scalar(select(Loans.emi)), db.scalar(select(Loans.emi_day))) == (D(20000), 5)
    # What was bought before stays as it was
    bought = [item["amount"] for item in show(api, first["id"])["installments"] if item["status"] == "POSTED"]
    assert set(map(D, bought)) == {D(1000)}
    assert titles(api)[0] == "Changed 2 SIPs and 1 recurring payment and 1 EMI"


def test_all_of_them_change_or_none(api, db, change, add_account, add):  # noqa: F811
    sip, netflix = create(api), add(add_account())
    text = change(
        {"recurring_id": netflix["ref"], "amount": "649"},
        {"sip_id": sip["id"], "schedule": {"next_date": "2024-01-10", "interval_count": 1, "interval_unit": "MONTH"}},
        expected=422,
    )
    assert "Alpha Fund" in text
    assert db.scalar(select(RecurringPayments.amount)) == D(500)


def test_they_can_be_undone_together(api, db, change, add_account, add):  # noqa: F811
    sip, netflix = create(api), add(add_account())
    change({"recurring_id": netflix["ref"], "amount": "649"}, {"sip_id": sip["id"], "amount": "3000"})
    ids = [api.get("/activity").json()["items"][0]["id"]]
    plan = api.post("/activity/undo/check", json={"ids": ids}).json()
    assert api.post("/activity/undo", json={"ids": ids, "later_count": plan["later_count"]}).status_code < 300
    db.expire_all()
    assert (db.scalar(select(SIPS.amount)), db.scalar(select(RecurringPayments.amount))) == (D(1000), D(500))


def test_pausing_resuming_and_stopping(api, change, add_account, add):  # noqa: F811
    sip, netflix = create(api), add(add_account())
    both = ({"sip_id": sip["id"]}, {"recurring_id": netflix["ref"]})
    change(*({**item, "status": "PAUSED"} for item in both))
    assert show(api, sip["id"])["status"] == "PAUSED" and found(api)[0]["status"] == "PAUSED"
    change(*({**item, "status": "ACTIVE"} for item in both))
    assert show(api, sip["id"])["status"] == "ACTIVE" and found(api)[0]["status"] != "PAUSED"
    change(*({**item, "status": "STOPPED"} for item in both))
    assert show(api, sip["id"])["status"] == "STOPPED" and found(api) == []


def test_a_skip_names_its_day_so_that_asking_twice_skips_once(api, change, add_account, add):  # noqa: F811
    sip, netflix = create(api), add(add_account())
    both = [{"sip_id": sip["id"], "skip": sip["next_date"]}, {"recurring_id": netflix["ref"], "skip": "2024-02-05"}]
    change(*both)
    assert found(api)[0]["next_date"] == "2024-03-05"
    assert show(api, sip["id"])["next_date"] == "2024-03-10"
    assert "no longer" in change(both[1], expected=409)
    change(both[0], expected=409)
    assert found(api)[0]["next_date"] == "2024-03-05"


def test_a_new_day_account_and_end(api, change, add_account, add):  # noqa: F811
    netflix, axis = add(add_account()), add_account("Axis")
    sip = create(api)
    terms = {
        "schedule": {"next_date": "2024-02-15", "interval_count": 2, "interval_unit": "WEEK"},
        "account_id": axis["id"],
        "end_date": "2024-12-31",
    }
    change({"recurring_id": netflix["ref"], **terms}, {"sip_id": sip["id"], **terms})
    now = found(api)[0]
    assert (now["next_date"], now["frequency"], now["account_id"]) == (
        "2024-02-15",
        "Every 2 weeks on Thursday",
        axis["id"],
    )
    assert now["plan"]["end_date"] == "2024-12-31"
    sip = show(api, sip["id"])
    assert (sip["next_date"], sip["account_id"], sip["end_date"]) == ("2024-02-15", axis["id"], "2024-12-31")
    # An empty end is one that wasn't touched
    change(
        {"recurring_id": netflix["ref"], "amount": "600", "end_date": None},
        {"sip_id": sip["id"], "amount": "600", "end_date": None},
    )
    assert found(api)[0]["plan"]["end_date"] == show(api, sip["id"])["end_date"] == "2024-12-31"
    change({"recurring_id": netflix["ref"], "no_end": True}, {"sip_id": sip["id"], "no_end": True})
    assert found(api)[0]["plan"]["end_date"] is None and show(api, sip["id"])["end_date"] is None


def test_what_cannot_be_right_is_refused(api, change, add_account, add):  # noqa: F811
    netflix = add(add_account())
    item = {"recurring_id": netflix["ref"]}
    change({**item, "amount": "600"}, {**item, "amount": "700"}, expected=422)
    change({"amount": "600"}, expected=422)
    change({**item, "quantity": "3"}, expected=422)
    change({**item, "amount": "-5"}, expected=422)
    change(expected=422)


def test_nobody_changes_the_payments_of_others(api, other_api, change, add_account, add, loan):  # noqa: F811
    sip, netflix = create(api), add(add_account())
    for item in ({"sip_id": sip["id"]}, {"recurring_id": netflix["ref"]}, {"loan_id": loan["id"]}):
        change({**item, "amount": "1"}, client=other_api, expected=404)


def test_many_sips_take_as_many_trips_as_a_few(api, change, trips):  # noqa: F811
    ids = [create(api, start_date="2024-01-10")["id"] for _ in range(8)]
    few = trips(lambda: change(*({"sip_id": item, "amount": "1500"} for item in ids[:2])))
    many = trips(lambda: change(*({"sip_id": item, "amount": "1600"} for item in ids)))
    # Each SIP is looked up by itself at most once
    assert many - few <= 6, (few, many)
