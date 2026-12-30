"""SIPs, on Wednesday 31 January 2024. The fund has a NAV of 10 on every working day."""

from datetime import date, timedelta
from decimal import Decimal

import pytest
from sqlalchemy import func, select, update

from app.models import SIPS, Holdings, SipInstallments, Transactions
from app.services import nav_service, sip_service
from tests.helpers import TODAY, weekday_navs, write_navs

MFAPI = "https://api.mfapi.in/mf/100"


@pytest.fixture(autouse=True)
def fund(make_fund, network):
    make_fund(100, "Alpha Fund", nav="10")
    write_navs(100, weekday_navs(date(2023, 1, 2), TODAY))
    network.get(MFAPI, json={"data": []})


def plan(**changes):
    return {
        "scheme_code": 100,
        "amount": "1000",
        "interval_count": 1,
        "interval_unit": "MONTH",
        "start_date": "2023-11-10",
        "end_date": "2024-04-30",
        **changes,
    }


def preview(api, **changes):
    response = api.post("/sips/preview", json=plan(**changes))
    assert response.status_code == 200, response.text
    return response.json()


def every(api, url, **params):
    """All rows of a list that is sent in pages."""
    rows, total = [], 1
    while len(rows) < total:
        page = api.get(url, params={**params, "offset": len(rows)}).json()
        assert len(page["items"]) <= 30
        rows, total = rows + page["items"], page["total"]
        if not page["items"]:
            break
    return rows


def show(api, sip_id):
    """A SIP with every purchase, oldest first."""
    url = f"/sips/{sip_id}"
    rows = every(api, f"{url}/installments", upcoming=False) + every(api, f"{url}/installments", upcoming=True)
    return {**api.get(url).json(), "installments": sorted(rows, key=lambda item: item["date"])}


def create(api, edit=None, added=(), **changes):
    """Preview, optionally edit the dates, then create: what the screens do."""
    keys = ("sequence", "date", "selected")
    dates = [{key: item[key] for key in keys} for item in reversed(preview(api, **changes)["items"])]
    planned = [dict(item) for item in dates]
    if edit:
        edit(dates)
    changed = [now for now, before in zip(dates, planned, strict=True) if now != before]
    response = api.post("/sips", json={**plan(**changes), "changed": changed, "added": list(added)})
    assert response.status_code == 201, response.text
    return show(api, response.json()["id"])


def statuses(sip):
    return {item["date"]: item["status"] for item in sip["installments"]}


def patch(api, sip, expected=200, **body):
    response = api.patch(f"/sips/{sip['id']}", json=body)
    assert response.status_code == expected, response.text
    return show(api, sip["id"]) if expected == 200 else response.json()


def patch_item(api, sip, day, expected=200, **body):
    [item] = [item for item in sip["installments"] if item["date"] == day]
    response = api.patch(f"/sips/{sip['id']}/installments/{item['id']}", json=body)
    assert response.status_code == expected, response.text
    return show(api, sip["id"]) if expected == 200 else response.json()


def units_held(db):
    db.expire_all()
    return db.scalar(select(Holdings.total_units))


def bought_on(db):
    db.expire_all()
    return [day.isoformat() for day in db.scalars(select(Transactions.txn_date).order_by(Transactions.txn_date))]


# ---------- The list of dates ----------


def test_preview_lists_the_past_dates_latest_first_with_their_nav(api):
    result = preview(api)
    assert result["frequency"] == "Every month"
    assert [item["date"] for item in result["items"]] == ["2024-01-10", "2023-12-10", "2023-11-10"]
    assert result["last_past_date"] == "2024-01-10"
    assert (result["total"], result["selected"], result["selected_past"]) == (3, 6, 3)
    assert (result["first"]["date"], result["next_date"], result["last_date"]) == (
        "2023-11-10",
        "2024-02-10",
        "2024-04-10",
    )
    sunday = result["items"][1]
    assert (sunday["nav_date"], sunday["units"], sunday["is_past"]) == ("2023-12-11", "100.000000", True)


def test_a_plan_that_starts_later_has_nothing_to_check(api):
    result = preview(api, start_date="2024-02-10")
    assert (result["items"], result["total"], result["selected"], result["next_date"]) == ([], 0, 3, "2024-02-10")
    assert (result["first"]["nav"], result["first"]["is_past"], result["first"]["selected"]) == (None, False, True)


def test_a_plan_that_has_ended_has_no_next_date(api):
    assert preview(api, end_date="2023-12-31")["next_date"] is None


def test_preview_saves_nothing(api, db):
    preview(api)
    assert db.scalar(select(func.count(SIPS.id))) == 0


def test_preview_by_number_of_purchases(api):
    result = preview(api, end_date=None, installment_count=3, interval_count=2, interval_unit="WEEK")
    assert [item["date"] for item in result["items"]] == ["2023-12-08", "2023-11-24", "2023-11-10"]


def test_open_ended_preview_shows_a_year_ahead(api):
    assert preview(api, end_date=None)["last_date"] == "2025-01-10"
    assert preview(api, end_date=None, start_date="2030-01-01")["first"]["date"] == "2030-01-01"


def test_daily_preview_leaves_weekends_unselected(api):
    dates = preview(api, interval_unit="DAY", start_date="2024-01-05", end_date="2024-01-08")["items"]
    assert [(item["selected"], item["note"]) for item in dates] == [
        (True, None),
        (False, "Weekend"),
        (False, "Weekend"),
        (True, None),
    ]


def test_dates_before_the_fund_began_are_unselected(api):
    first = preview(api, start_date="2022-12-10")["first"]
    assert (first["selected"], first["note"]) == (False, "Before the fund's first NAV")


def test_preview_still_works_when_navs_cannot_be_reached(api, network, nav_folder):
    (nav_folder / "100.csv").unlink()
    network.replace("GET", MFAPI, status=500)
    result = preview(api)
    assert "mfapi.in" in result["warning"]
    assert len(result["items"]) == 3


@pytest.mark.parametrize(
    "change",
    [
        {"amount": "0"},
        {"interval_count": 0},
        {"interval_unit": "FORTNIGHT"},
        {"end_date": "2023-01-01"},
        {"installment_count": 5},
        {"start_date": "1900-01-01"},
        {"interval_unit": "DAY", "start_date": "2000-01-01"},
        {"end_date": None, "installment_count": 3000, "interval_unit": "YEAR", "interval_count": 365},
    ],
    ids=["amount", "every 0", "unit", "ends early", "two ends", "too old", "too many", "past 2100"],
)
def test_impossible_plans_are_refused(api, change):
    assert api.post("/sips/preview", json=plan(**change)).status_code == 422


def test_unknown_fund(api):
    assert api.post("/sips/preview", json=plan(scheme_code=9)).status_code == 404


def test_preview_comes_in_pages_with_the_neighbours_of_each(api):
    body = plan(interval_unit="DAY", start_date="2023-11-01", end_date="2024-01-31")
    first = api.post("/sips/preview", json=body).json()
    second = api.post("/sips/preview", json=body, params={"offset": 30}).json()
    assert (first["total"], len(first["items"]), first["after"]) == (92, 30, None)
    assert (first["items"][0]["date"], first["items"][-1]["date"], first["before"]) == (
        "2024-01-31",
        "2024-01-02",
        "2024-01-01",
    )
    assert (second["after"], second["items"][0]["sequence"]) == ("2024-01-02", 61)
    assert first["last_date"] == "2024-01-31"
    assert first["selected"] == first["selected_past"] == 66  # working days
    assert api.post("/sips/preview", json=body, params={"limit": 31}).status_code == 422


# ---------- Creating ----------


def test_purchases_can_be_added_between_the_planned_ones(api, db):
    added = [{"date": "2023-12-20", "amount": "500"}, {"date": "2023-11-01"}, {"date": "2024-04-20"}]
    sip = create(api, added=added)
    assert list(statuses(sip).items())[:4] == [
        ("2023-11-01", "POSTED"),
        ("2023-11-10", "POSTED"),
        ("2023-12-10", "POSTED"),
        ("2023-12-20", "POSTED"),
    ]
    assert list(statuses(sip))[-1] == "2024-04-20"
    assert sip["invested"] == "4500.00"  # the neighbours keep their own amounts


def test_changes_reach_rows_beyond_the_first_page(api):
    days = {"interval_unit": "DAY", "start_date": "2023-11-01", "end_date": "2024-01-31"}
    body = {**plan(**days), "changed": [{"sequence": 90, "date": "2024-01-30", "selected": True, "amount": "7"}]}
    sip = show(api, api.post("/sips", json=body).json()["id"])
    assert row(sip, "2024-01-30")["amount"] == "7.00"
    assert len(sip["installments"]) == 92


def test_adding_a_purchase_to_a_running_sip(api, db):
    sip = create(api)
    url = f"/sips/{sip['id']}/installments"
    page = api.get(url, params={"upcoming": True}).json()
    assert (page["before"], page["first"], page["last"]) == ("2024-01-10", "2023-11-10", "2024-04-10")
    assert api.post(url, json={"date": "2023-12-20", "amount": "250", "nav": "5"}).status_code in (200, 201)
    changed = show(api, sip["id"])
    assert (row(changed, "2023-12-20")["units"], units_held(db)) == ("50.000000", 350)
    later = row(changed, "2024-01-10")
    assert later["held_units"] == "350.000000"  # the total after it counts the added one too
    before = {item["date"]: item for item in sip["installments"]}
    assert all(
        {**row(changed, day), "held_units": None} == {**item, "held_units": None} for day, item in before.items()
    )
    assert api.post(url, json={"date": "2023-12-20"}).status_code == 409


def test_added_purchases_do_not_disturb_the_schedule(api, db, set_today):
    sip = create(api, end_date=None, added=[{"date": "2023-12-20"}])
    set_today(TODAY + timedelta(days=60))
    sip_service.run_all(db)
    dates = list(statuses(show(api, sip["id"])))
    assert dates[-1] == "2025-03-10"
    assert len(dates) == len(set(dates))


def test_past_dates_become_transactions_and_future_ones_wait(api, db):
    sip = create(api)
    assert list(statuses(sip).values()) == ["POSTED"] * 3 + ["SCHEDULED"] * 3
    assert (sip["invested"], sip["units"], sip["value"]) == ("3000.00", "300.000000", "3000.00")
    assert (sip["status"], sip["next_date"], sip["posted_count"]) == ("ACTIVE", "2024-02-10", 3)
    assert units_held(db) == 300


def test_unselected_and_moved_dates_are_respected(api, db):
    def edit(dates):
        dates[0]["selected"] = False
        dates[1]["date"] = "2023-12-20"

    sip = create(api, edit)
    assert statuses(sip)["2023-11-10"] == "SKIPPED"
    assert bought_on(db) == ["2023-12-20", "2024-01-10"]


def test_impossible_changes_are_refused(api):
    every_one = [{"sequence": index, "date": f"2024-01-{index + 1:02}", "selected": False} for index in range(6)]
    for body in (
        {"changed": [{"sequence": 0, "date": "2023-12-10"}]},  # taken by the second purchase
        {"changed": [{"sequence": 0, "date": "2023-11-11"}, {"sequence": 0, "date": "2023-11-12"}]},
        {"changed": [{"sequence": 40, "date": "2023-11-11"}]},
        {"changed": every_one},
        {"changed": [{"sequence": 0, "date": "2022-01-01"}]},  # before the first NAV
        {"added": [{"date": "2023-12-10"}]},
        {"added": [{"date": "2022-01-01"}]},
    ):
        assert api.post("/sips", json={**plan(), **body}).status_code in (409, 422), body


def test_purchase_waits_until_its_nav_is_published(api, db, set_today):
    sip = create(api, start_date="2024-02-01", end_date="2024-02-01")
    set_today(date(2024, 2, 1))
    sip_service.run_all(db)
    assert statuses(show(api, sip["id"])) == {"2024-02-01": "WAITING"}

    write_navs(100, weekday_navs(date(2023, 1, 2), date(2024, 2, 1)))
    assert sip_service.run_all(db) == 1
    done = show(api, sip["id"])
    assert (statuses(done), done["status"]) == ({"2024-02-01": "POSTED"}, "FINISHED")


def test_sip_is_created_even_when_navs_cannot_be_reached(api, db, network, nav_folder):
    (nav_folder / "100.csv").unlink()
    network.replace("GET", MFAPI, status=500)
    sip = create(api)
    assert list(statuses(sip).values())[:3] == ["WAITING"] * 3
    write_navs(100, weekday_navs(date(2023, 1, 2), TODAY))
    assert sip_service.run_all(db) == 3


# ---------- The daily job ----------


def test_running_the_job_twice_buys_only_once(api, db):
    create(api)
    assert sip_service.run_all(db) == 0
    assert db.scalar(select(func.count(Transactions.id))) == 3


def test_jobs_running_at_the_same_time_buy_only_once(api, db):
    from concurrent.futures import ThreadPoolExecutor

    from app.db.session import SessionLocal

    create(api)
    db.execute(update(SipInstallments).values(status="SCHEDULED", transaction_id=None))
    db.query(Transactions).delete()
    db.commit()

    def run(_):
        with SessionLocal() as session:
            return sip_service.run_all(session)

    with ThreadPoolExecutor(4) as pool:
        assert sum(pool.map(run, range(4))) == 3
    assert units_held(db) == 300


def test_open_ended_sip_keeps_its_schedule_a_year_ahead(api, db, set_today):
    sip = create(api, end_date=None)
    set_today(TODAY + timedelta(days=60))
    sip_service.run_all(db)
    dates = list(statuses(show(api, sip["id"])))
    assert dates[-1] == "2025-03-10"
    assert len(dates) == len(set(dates))


def test_sip_with_an_end_is_not_extended(api, db, set_today):
    sip = create(api)
    set_today(date(2025, 6, 1))
    sip_service.run_all(db)
    assert list(statuses(show(api, sip["id"])))[-1] == "2024-04-10"


def test_one_broken_sip_does_not_stop_the_others(api, db, set_today, monkeypatch):
    first, second = create(api, start_date="2024-02-01"), create(api, start_date="2024-02-01")
    set_today(date(2024, 2, 2))
    write_navs(100, weekday_navs(date(2023, 1, 2), date(2024, 2, 2)))
    original = sip_service._post_due

    def fail_for_first(session, sip):
        if sip.public_id == first["id"]:
            raise RuntimeError("broken")
        return original(session, sip)

    monkeypatch.setattr(sip_service, "_post_due", fail_for_first)
    assert sip_service.run_all(db) == 1
    assert show(api, second["id"])["posted_count"] == 1


def test_daily_job_refreshes_navs_and_then_buys(api, db, client, set_today, network):
    create(api, start_date="2024-02-01", end_date="2024-02-01")
    set_today(date(2024, 2, 2))
    network.replace("GET", MFAPI, json={"data": [{"date": "01-02-2024", "nav": "12.5"}]})
    assert client.post("/admin/run-daily-job").status_code == 401
    assert client.post("/admin/run-daily-job", headers={"X-Admin-Token": "test-admin-token"}).status_code == 202
    assert api.get("/mf/100").json()["latest_nav"] == "12.500000"
    assert db.scalar(select(Transactions.units)) == 80


def test_daily_job_buys_at_amfis_nav_when_mfapi_is_behind(api, db, client, set_today, network):
    create(api, start_date="2024-02-01", end_date="2024-02-01")
    set_today(date(2024, 2, 2))
    network.replace("GET", MFAPI, json={"data": []})
    amfi = {"data": {"nav_groups": [{"historical_records": [{"date": "2024-02-01", "nav": 12.5}]}]}}
    network.get("https://www.amfiindia.com/api/nav-history", json=amfi)
    client.post("/admin/run-daily-job", headers={"X-Admin-Token": "test-admin-token"})
    assert db.execute(select(Transactions.nav_date, Transactions.units)).one() == (date(2024, 2, 1), 80)


def test_daily_job_survives_a_source_that_is_down(api, db, network, set_today):
    from app.services import daily_service

    create(api)
    set_today(date(2024, 2, 5))
    network.replace("GET", MFAPI, status=500)
    nav_service.forget_fetches()
    assert daily_service.refresh_navs(db) == 0


# ---------- Pause, stop and edit ----------


def test_nothing_is_bought_while_paused(api, db, set_today):
    sip = create(api, end_date="2024-04-30")
    patch(api, sip, status="PAUSED")
    set_today(date(2024, 3, 15))
    write_navs(100, weekday_navs(date(2023, 1, 2), date(2024, 3, 15)))
    assert sip_service.run_all(db) == 0
    resumed = patch(api, sip, status="ACTIVE")
    assert list(statuses(resumed).values()) == ["POSTED"] * 3 + ["SKIPPED"] * 2 + ["SCHEDULED"]


def test_purchase_from_before_the_pause_still_goes_through(api, db, set_today):
    sip = create(api, start_date="2024-02-01", end_date="2024-05-01")
    set_today(date(2024, 2, 1))
    patch(api, sip, status="PAUSED")
    write_navs(100, weekday_navs(date(2023, 1, 2), date(2024, 2, 1)))
    assert sip_service.run_all(db) == 1


def test_stop_cancels_what_is_left_for_good(api, db):
    sip = create(api)
    stopped = patch(api, sip, status="STOPPED")
    assert (stopped["status"], stopped["end_date"], stopped["next_date"]) == ("STOPPED", "2024-01-31", None)
    assert list(statuses(stopped).values()) == ["POSTED"] * 3 + ["SKIPPED"] * 3
    patch(api, sip, 409, status="ACTIVE")
    patch_item(api, stopped, "2024-02-10", 409, skipped=False)


def test_new_amount_applies_only_from_now_on(api):
    changed = patch(api, create(api), amount="2000")
    assert [item["amount"] for item in changed["installments"]] == ["1000.00"] * 3 + ["2000.00"] * 3


def test_end_date_can_move_both_ways(api):
    sip = create(api)
    shorter = patch(api, sip, end_date="2024-02-15")
    assert list(statuses(shorter))[-1] == "2024-02-10"
    longer = patch(api, sip, end_date="2024-05-31")
    assert list(statuses(longer))[-1] == "2024-05-10"
    endless = patch(api, sip, end_date=None)
    assert (endless["end_date"], list(statuses(endless))[-1]) == (None, "2025-01-10")
    patch(api, sip, 422, end_date="2023-11-01")  # before its first purchase


def test_a_plan_that_ended_in_the_past_buys_only_up_to_its_end(api, db, set_today):
    sip = create(api, end_date="2023-12-31")
    assert statuses(sip) == {"2023-11-10": "POSTED", "2023-12-10": "POSTED"}
    assert (sip["status"], sip["end_date"], sip["next_date"]) == ("FINISHED", "2023-12-31", None)
    set_today(date(2024, 6, 1))
    write_navs(100, weekday_navs(date(2023, 1, 2), date(2024, 6, 1)))
    assert sip_service.run_all(db) == 0
    assert bought_on(db) == ["2023-11-10", "2023-12-10"]


def test_the_daily_job_stops_at_the_end_date(api, db, set_today):
    create(api, end_date="2024-03-10")
    set_today(date(2024, 6, 1))
    write_navs(100, weekday_navs(date(2023, 1, 2), date(2024, 6, 1)))
    assert sip_service.run_all(db) == 2  # February, and the day of the end itself
    assert sip_service.run_all(db) == 0


def test_the_daily_job_never_buys_a_date_after_the_end(api, db, set_today):
    """Whatever is in the list, such as rows from before this was checked."""
    sip = create(api, end_date="2024-04-30")
    db.execute(update(SIPS).values(end_date=date(2024, 2, 29)))
    db.commit()
    set_today(date(2024, 6, 1))
    write_navs(100, weekday_navs(date(2023, 1, 2), date(2024, 6, 1)))
    assert sip_service.run_all(db) == 1
    assert statuses(show(api, sip["id"]))["2024-03-10"] != "POSTED"


def after(api, sip, day):
    return api.get(f"/sips/{sip['id']}/after", params={"day": day}).json()


@pytest.mark.parametrize("remove", [True, False])
def test_an_end_in_the_past_can_take_later_purchases_along(api, db, remove):
    sip = create(api)
    assert after(api, sip, "2023-11-30") == {"count": 2, "amount": "2000.00"}
    ended = patch(api, sip, end_date="2023-11-30", remove_later=remove)
    kept = ["2023-11-10"] if remove else ["2023-11-10", "2023-12-10", "2024-01-10"]
    assert bought_on(db) == kept == list(statuses(ended))
    assert units_held(db) == 100 * len(kept)
    assert (ended["status"], ended["next_date"]) == ("FINISHED", None)


def test_purchases_that_were_sold_since_cannot_go(api, db):
    sip = create(api)
    sale = {"scheme_code": 100, "txn_type": "SELL", "txn_date": "2024-01-20", "units": "250"}
    response = api.post("/transactions", json=sale)
    assert response.status_code == 201, response.text
    assert "keep the purchases" in patch(api, sip, 409, end_date="2023-11-30", remove_later=True)["detail"]
    assert len(statuses(show(api, sip["id"]))) == 6  # nothing changed


def test_no_purchase_is_put_after_the_end(api):
    sip = create(api, end_date="2024-02-15")
    added = api.post(f"/sips/{sip['id']}/installments", json={"date": "2024-02-20"})
    assert added.status_code == 422
    assert "ends on 15 Feb 2024" in added.json()["detail"]
    patch_item(api, sip, "2024-02-10", 422, date="2024-02-16")
    patch_item(api, sip, "2024-02-10", date="2024-02-15")
    late = api.post("/sips", json={**plan(end_date="2023-12-31"), "added": [{"date": "2024-01-15"}]})
    assert late.status_code == 422


def test_nobody_counts_the_purchases_of_others(api, other_api):
    sip = create(api)
    assert other_api.get(f"/sips/{sip['id']}/after", params={"day": "2023-11-30"}).status_code == 404


# ---------- Changing one purchase ----------


def test_skip_and_bring_back_a_past_purchase(api, db):
    sip = create(api)
    skipped = patch_item(api, sip, "2023-12-10", skipped=True)
    assert (skipped["invested"], units_held(db)) == ("2000.00", 200)
    back = patch_item(api, skipped, "2023-12-10", skipped=False)
    assert (back["invested"], units_held(db)) == ("3000.00", 300)


def test_move_and_reprice_a_past_purchase(api, db):
    sip = create(api)
    moved = patch_item(api, sip, "2023-12-10", date="2023-12-15", amount="500")
    assert moved["invested"] == "2500.00"
    assert bought_on(db) == ["2023-11-10", "2023-12-15", "2024-01-10"]


def test_move_a_past_purchase_into_the_future(api, db):
    moved = patch_item(api, create(api), "2024-01-10", date="2024-02-05")
    assert statuses(moved)["2024-02-05"] == "SCHEDULED"
    assert units_held(db) == 200


def test_two_purchases_cannot_share_a_date_or_predate_the_fund(api):
    sip = create(api)
    patch_item(api, sip, "2024-02-10", 409, date="2024-03-10")
    patch_item(api, sip, "2024-02-10", 422, date="2020-01-01")


def test_skipping_units_that_were_already_sold_is_refused(api, db):
    sip = create(api)
    sale = {"scheme_code": 100, "txn_type": "SELL", "txn_date": "2024-01-15", "units": "250"}
    assert api.post("/transactions", json=sale).status_code == 201
    patch_item(api, sip, "2023-12-10", 409, skipped=True)
    assert units_held(db) == 50


def test_deleting_a_sip_transaction_is_not_undone_by_the_next_run(api, db):
    sip = create(api)
    txn_id = sip["installments"][0]["transaction_id"]
    assert api.delete(f"/transactions/{txn_id}").status_code == 204
    assert sip_service.run_all(db) == 0
    assert statuses(show(api, sip["id"]))["2023-11-10"] == "SKIPPED"


def test_a_sip_transaction_must_stay_a_purchase_of_the_same_fund(api, make_fund):
    make_fund(200)
    txn = create(api)["installments"][0]["transaction_id"]
    body = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2023-11-13", "amount": "900"}
    assert api.put(f"/transactions/{txn}", json=body).status_code == 200
    assert api.put(f"/transactions/{txn}", json={**body, "txn_type": "SELL"}).status_code == 422
    assert api.put(f"/transactions/{txn}", json={**body, "scheme_code": 200}).status_code == 422


# ---------- Deleting ----------


def test_delete_keeps_the_purchases_unless_asked(api, db):
    sip = create(api)
    assert api.delete(f"/sips/{sip['id']}").status_code == 204
    assert units_held(db) == 300
    assert db.scalar(select(func.count(Transactions.id)).where(Transactions.sip_id.is_not(None))) == 0


def test_delete_with_purchases(api, db):
    sip = create(api)
    api.delete(f"/sips/{sip['id']}", params={"with_transactions": True})
    assert units_held(db) == 0
    assert db.scalar(select(func.count(SipInstallments.id))) == 0


def test_deleting_a_sip_leaves_other_purchases_of_the_fund(api, db):
    own = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2023-11-13", "amount": "500"}
    assert api.post("/transactions", json=own).status_code == 201
    sip, other = create(api), create(api, amount="200")
    assert units_held(db) == 410
    assert api.delete(f"/sips/{sip['id']}", params={"with_transactions": True}).status_code == 204
    assert units_held(db) == 110
    assert show(api, other["id"])["posted_count"] == 3


def test_a_deleted_sip_takes_its_holding_along_and_gives_the_money_back(api):
    account = {"name": "HDFC", "type": "SAVINGS", "opening_balance": "10000", "opened_on": "2023-01-01"}
    response = api.post("/accounts", json=account)
    assert response.status_code == 201, response.text
    account_id = response.json()["id"]
    sip = create(api, account_id=account_id)
    assert api.get(f"/accounts/{account_id}").json()["balance"] == "7000.00"
    assert api.get("/portfolio/holdings").json()["total"] == 1
    api.delete(f"/sips/{sip['id']}", params={"with_transactions": True})
    assert api.get(f"/accounts/{account_id}").json()["balance"] == "10000.00"
    assert api.get("/portfolio/holdings").json()["total"] == 0


def test_purchases_that_were_sold_since_cannot_be_deleted(api, db):
    sip = create(api)
    sale = {"scheme_code": 100, "txn_type": "SELL", "txn_date": "2024-01-15", "units": "300"}
    sold = api.post("/transactions", json=sale)
    assert sold.status_code == 201
    response = api.delete(f"/sips/{sip['id']}", params={"with_transactions": True})
    assert response.status_code == 409
    assert "Delete that sale first, or keep the purchases" in response.json()["detail"]
    assert response.json()["in_the_way"] == {"id": sold.json()["id"], "kind": "funds", "on": "2024-01-15"}
    assert show(api, sip["id"])["posted_count"] == 3  # nothing was deleted
    assert api.delete(f"/sips/{sip['id']}").status_code == 204


# ---------- A new schedule ----------


def schedule(next_date, unit="MONTH", count=1, **more):
    return {"next_date": next_date, "interval_count": count, "interval_unit": unit, **more}


def test_a_new_schedule_replaces_only_what_is_still_to_come(api, db, set_today):
    sip = create(api)
    changed = patch(api, sip, schedule=schedule("2024-02-05", "WEEK", 2), end_date="2024-03-10")
    assert (changed["frequency"], changed["next_date"]) == ("Every 2 weeks on Monday", "2024-02-05")
    assert changed["start_date"] == "2023-11-10"  # still where it began
    assert statuses(changed) == {
        "2023-11-10": "POSTED",
        "2023-12-10": "POSTED",
        "2024-01-10": "POSTED",
        "2024-02-05": "SCHEDULED",
        "2024-02-19": "SCHEDULED",
        "2024-03-04": "SCHEDULED",
    }
    assert units_held(db) == 300
    sip_service.run_all(db)
    assert statuses(show(api, sip["id"])) == statuses(changed)  # the daily run agrees

    again = patch(api, sip, schedule=schedule("2024-02-20"))
    assert list(statuses(again))[3:] == ["2024-02-20"]
    assert len({item["sequence"] for item in again["installments"]}) == 4


def test_a_new_schedule_goes_on_by_its_own_rule(api, db, set_today):
    sip = create(api, end_date=None)
    patch(api, sip, schedule=schedule("2024-02-23", repeat_on="LAST_WEEKDAY"))
    set_today(date(2024, 6, 30))
    sip_service.run_all(db)
    dates = list(statuses(show(api, sip["id"])))
    assert dates[3:6] == ["2024-02-23", "2024-03-29", "2024-04-26"]
    assert dates[-1] == "2025-06-27"


def test_a_purchase_added_by_hand_survives_a_new_schedule(api):
    sip = create(api)
    assert api.post(f"/sips/{sip['id']}/installments", json={"date": "2024-02-15"}).status_code == 201
    changed = patch(api, sip, schedule=schedule("2024-02-20"))
    assert list(statuses(changed))[3:] == ["2024-02-15", "2024-02-20", "2024-03-20", "2024-04-20"]


def test_a_paused_sip_with_a_new_schedule_buys_nothing_it_missed(api, db, set_today):
    sip = create(api)
    patch(api, sip, status="PAUSED")
    patch(api, sip, schedule=schedule("2024-02-05", "WEEK"))
    set_today(date(2024, 2, 20))
    patch(api, sip, status="ACTIVE")
    days = statuses(show(api, sip["id"]))
    assert [days[day] for day in ("2024-02-05", "2024-02-12", "2024-02-19")] == ["SKIPPED"] * 3
    assert days["2024-02-26"] == "SCHEDULED"
    assert units_held(db) == 300


def test_a_schedule_far_ahead_does_not_look_finished(api):
    sip = create(api, end_date=None)
    changed = patch(api, sip, schedule=schedule("2025-09-01"), end_date="2025-12-31")
    assert (changed["status"], changed["next_date"]) == ("ACTIVE", "2025-09-01")


@pytest.mark.parametrize(
    "body",
    [
        {"schedule": schedule("2024-01-31")},  # today
        {"schedule": schedule("2024-05-10")},  # after the end
        {"schedule": schedule("2024-02-05", repeat_on="LAST_WEEKDAY")},
        {"schedule": schedule("2024-02-05", count=0)},
    ],
)
def test_a_schedule_that_does_not_fit_is_refused(api, body):
    sip = create(api)
    patch(api, sip, expected=422, **body)
    assert statuses(show(api, sip["id"])) == statuses(sip)


# ---------- Graphs and access ----------


def test_sip_graph_compares_with_the_index_and_with_a_lump_sum(api, db):
    navs = {"2023-11-10": "10", "2023-12-11": "20", "2024-01-10": "25", "2024-01-31": "50"}
    write_navs(100, navs)
    write_navs(120716, {"2023-11-10": "100", "2023-12-11": "100", "2024-01-10": "100", "2024-01-31": "110"})
    sip = create(api)
    result = api.get("/portfolio/sips/timeline", params={"sip_id": sip["id"], "benchmark": "NIFTY50"}).json()
    last = result["points"][-1]
    assert (last["invested"], last["value"]) == (3000, 9500)  # 100 + 50 + 40 units at 50
    assert last["benchmarks"] == {"NIFTY50": 3300, "LUMP_SUM": 15000}  # 3000 at 10 buys 300 units


def test_graphs_of_all_sips_together(api):
    create(api)
    create(api, amount="500")
    timeline = api.get("/portfolio/sips/timeline").json()
    assert timeline["points"][-1]["invested"] == 4500
    assert len(api.get("/portfolio/sips/timeline/by-holding").json()) == 2


def test_sip_graph_without_purchases(api):
    sip = create(api, start_date="2024-02-10")
    empty = {"points": [], "benchmarks": [], "period": None}
    assert api.get("/portfolio/sips/timeline", params={"sip_id": sip["id"]}).json() == empty


def test_users_never_see_or_touch_each_others_sips(api, other_api):
    sip = create(api)
    url = f"/sips/{sip['id']}"
    item = f"{url}/installments/{sip['installments'][0]['id']}"
    assert other_api.get("/sips").json()["total"] == 0
    assert other_api.get(url).status_code == 404
    assert other_api.patch(url, json={"status": "STOPPED"}).status_code == 404
    assert other_api.patch(item, json={"skipped": True}).status_code == 404
    assert other_api.delete(url).status_code == 404
    assert other_api.get(f"{url}/installments").status_code == 404
    assert other_api.post(f"{url}/installments", json={"date": "2023-12-20"}).status_code == 404
    assert other_api.get("/portfolio/sips/timeline", params={"sip_id": sip["id"]}).status_code == 404
    mine = create(other_api)
    assert (
        other_api.patch(f"/sips/{mine['id']}/installments/{sip['installments'][0]['id']}", json={}).status_code == 404
    )
    assert [row["id"] for row in api.get("/sips").json()["items"]] == [sip["id"]]


# ---------- Own figures, many at once, and weekdays ----------


def change_many(api, sip, days, expected=200, **body):
    ids = [item["id"] for item in sip["installments"] if item["date"] in days]
    response = api.patch(f"/sips/{sip['id']}/installments", json={"ids": ids, **body})
    assert response.status_code == expected, response.text
    return show(api, sip["id"]) if expected == 200 else response.json()


def row(sip, day):
    [item] = [item for item in sip["installments"] if item["date"] == day]
    return item


def test_every_field_of_a_date_can_be_set_before_creating(api, db):
    def edit(dates):
        dates[0].update(amount="2000", nav="8")
        dates[1].update(units="99.5")

    sip = create(api, edit)
    later = row(sip, "2024-03-10")
    api.patch(f"/sips/{sip['id']}/installments/{later['id']}", json={"amount": "1500", "nav": "11"})
    sip = show(api, sip["id"])
    first, second, upcoming = (row(sip, day) for day in ("2023-11-10", "2023-12-10", "2024-03-10"))
    assert (first["amount"], first["nav"], first["units"], first["nav_is_custom"]) == (
        "2000.00",
        "8.000000",
        "250.000000",
        True,
    )
    assert (second["nav"], second["units"], second["units_are_custom"]) == ("10.000000", "99.500000", True)
    assert (upcoming["amount"], upcoming["nav"], upcoming["status"]) == ("1500.00", "11.000000", "SCHEDULED")


def test_an_upcoming_custom_price_is_used_on_its_day(api, db, set_today):
    sip = create(api)
    api.patch(f"/sips/{sip['id']}/installments/{row(sip, '2024-02-10')['id']}", json={"nav": "12.5"})
    set_today(date(2024, 2, 12))
    sip_service.run_all(db)
    bought = row(show(api, sip["id"]), "2024-02-10")
    assert (bought["status"], bought["nav"], bought["units"]) == ("POSTED", "12.500000", "80.000000")


def test_a_custom_price_allows_a_date_before_the_first_nav(api):
    def edit(dates):
        dates[0].update(date="2022-06-01", nav="5")

    assert row(create(api, edit), "2022-06-01")["units"] == "200.000000"


def test_many_amounts_change_in_one_go(api, db):
    sip = create(api)
    changed = change_many(api, sip, ["2023-11-10", "2023-12-10", "2024-03-10"], amount="2500")
    assert [item["amount"] for item in changed["installments"]] == [
        "2500.00",
        "2500.00",
        "1000.00",
        "1000.00",
        "2500.00",
        "1000.00",
    ]
    assert units_held(db) == 600
    assert db.scalar(select(func.count(Transactions.id))) == 3


def test_many_can_be_skipped_and_repriced(api, db):
    sip = create(api)
    past = ["2023-11-10", "2023-12-10"]
    assert units_held(db) == 300
    change_many(api, sip, past, nav="20")
    assert units_held(db) == 200
    change_many(api, sip, past, nav=None)
    assert units_held(db) == 300
    change_many(api, sip, past, skipped=True)
    assert units_held(db) == 100


def test_a_bulk_change_that_fails_changes_nothing(api, db):
    sip = create(api)
    sale = {"scheme_code": 100, "txn_type": "SELL", "txn_date": "2024-01-15", "units": "300"}
    assert api.post("/transactions", json=sale).status_code == 201
    change_many(api, sip, ["2023-11-10", "2023-12-10"], expected=409, amount="500")
    assert row(show(api, sip["id"]), "2023-11-10")["amount"] == "1000.00"


def test_bulk_changes_stay_within_one_sip_and_one_user(api, other_api):
    first, second = create(api), create(api)
    foreign = [first["installments"][0]["id"], second["installments"][0]["id"]]
    assert api.patch(f"/sips/{first['id']}/installments", json={"ids": foreign, "amount": "5"}).status_code == 404
    ids = foreign[:1]
    assert other_api.patch(f"/sips/{first['id']}/installments", json={"ids": ids, "amount": "5"}).status_code == 404


def test_repricing_a_past_purchase_keeps_its_old_amount(api):
    sip = create(api)
    patch(api, sip, amount="3000")
    changed = change_many(api, sip, ["2023-11-10"], nav="20")
    assert (row(changed, "2023-11-10")["amount"], row(changed, "2023-11-10")["units"]) == ("1000.00", "50.000000")


def test_an_edit_on_the_transactions_page_survives_a_later_change(api):
    sip = create(api)
    txn = row(sip, "2023-11-10")["transaction_id"]
    edit = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2023-11-14", "amount": "1200", "nav": "12"}
    assert api.put(f"/transactions/{txn}", json=edit).status_code == 200
    changed = change_many(api, show(api, sip["id"]), ["2023-11-14"], amount="2400")
    moved = row(changed, "2023-11-14")
    assert (moved["nav"], moved["units"]) == ("12.000000", "200.000000")


def test_a_stopped_sip_still_lets_its_purchases_be_corrected(api):
    sip = create(api)
    stopped = patch(api, sip, status="STOPPED")
    assert row(change_many(api, stopped, ["2023-11-10"], amount="1100"), "2023-11-10")["units"] == "110.000000"
    change_many(api, stopped, ["2024-03-10"], expected=409, amount="1100")


def test_a_sip_on_every_fourth_friday(api, db, set_today):
    sip = create(api, start_date="2023-11-24", end_date=None, repeat_on="SAME_WEEKDAY")
    assert (sip["frequency"], sip["repeat_on"]) == ("Every month on the fourth Friday", "SAME_WEEKDAY")
    assert [item["date"] for item in sip["installments"]][:4] == [
        "2023-11-24",
        "2023-12-22",
        "2024-01-26",
        "2024-02-23",
    ]
    set_today(date(2024, 6, 30))
    sip_service.run_all(db)  # the schedule grows by the same rule
    later = [item["date"] for item in show(api, sip["id"])["installments"]]
    assert later[-1] == "2025-06-27"


def test_the_last_weekday_rule_needs_a_last_weekday(api):
    body = plan(start_date="2023-11-10", repeat_on="LAST_WEEKDAY")
    assert api.post("/sips/preview", json=body).status_code == 422
    weekly = plan(interval_unit="WEEK", repeat_on="SAME_WEEKDAY")  # weeks always keep their weekday
    assert api.post("/sips/preview", json=weekly).json()["frequency"] == "Every week on Friday"


# ---------- The same quantity each time ----------


def edit_first(api, sip, **body):
    item = show(api, sip["id"])["installments"][0]
    assert api.patch(f"/sips/{sip['id']}/installments/{item['id']}", json=body).status_code == 200
    return show(api, sip["id"])["installments"][0]


def test_a_fixed_quantity_costs_what_the_day_asks(api):
    write_navs(100, {**weekday_navs(date(2023, 1, 2), TODAY), "2023-12-11": "12"})
    found = preview(api, amount=None, quantity="50.5")
    assert (found["quantity"], found["items"][0]["units"]) == ("50.500000", "50.500000")  # a fund has fractions
    sip = create(api, amount=None, quantity="50.5")
    items = show(api, sip["id"])["installments"]
    assert [(item["amount"], item["units"]) for item in items[:3]] == [
        ("505.00", "50.500000"),
        ("606.00", "50.500000"),
        ("505.00", "50.500000"),
    ]
    assert (items[3]["amount"], items[3]["is_estimate"]) == ("505.00", True)


def test_a_sip_has_an_amount_or_a_quantity(api):
    for sizes in ({"quantity": "5"}, {"amount": None}, {"amount": None, "quantity": "0"}):
        assert api.post("/sips/preview", json=plan(**sizes)).status_code == 422
    sip = create(api)
    assert api.patch(f"/sips/{sip['id']}", json={"amount": "10", "quantity": "1"}).status_code == 422


def test_changing_from_amount_to_quantity_and_back_leaves_the_past_alone(api):
    sip = create(api)
    url = f"/sips/{sip['id']}"
    changed = api.patch(url, json={"quantity": "20"}).json()
    assert (changed["quantity"], changed["amount"], changed["invested"]) == ("20.000000", "200.00", "3000.00")
    items = show(api, sip["id"])["installments"]
    assert (items[0]["amount"], items[-1]["units"], items[-1]["amount"]) == ("1000.00", "20.000000", "200.00")
    # A correction still knows that this one was for 1,000
    assert edit_first(api, sip, nav="8")["units"] == "125.000000"

    changed = api.patch(url, json={"amount": "700"}).json()
    assert (changed["quantity"], changed["amount"]) == (None, "700.00")
    last = show(api, sip["id"])["installments"][-1]
    assert (last["amount"], last["units"], last["is_estimate"]) == ("700.00", None, False)


def test_a_purchase_by_quantity_keeps_it_after_the_quantity_changes(api):
    sip = create(api, amount=None, quantity="20")
    api.patch(f"/sips/{sip['id']}", json={"quantity": "30"})
    first = edit_first(api, sip, nav="8")
    assert (first["units"], first["amount"]) == ("20.000000", "160.00")


# ---------- The page of one SIP ----------


def test_the_page_of_a_sip_shows_all_that_is_held_and_its_prices(api):
    sip = create(api)
    bought = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2023-12-20", "amount": "250", "nav": "5"}
    assert api.post("/transactions", json=bought).status_code == 201
    shown = show(api, sip["id"])
    in_sip = Decimal(shown["units"])
    assert Decimal(shown["held_units"]) == in_sip + 50
    paid = Decimal(shown["invested"]) + 250
    assert Decimal(shown["average_price"]) == pytest.approx(paid / (in_sip + 50), abs=Decimal("0.000001"))
    assert Decimal(shown["value"]) == pytest.approx(in_sip * Decimal(shown["price"]), abs=Decimal("0.01"))
    held = [Decimal(item["held_units"]) for item in shown["installments"] if item["status"] == "POSTED"]
    units = [Decimal(item["units"]) for item in shown["installments"] if item["status"] == "POSTED"]
    assert held == [units[0], units[0] + units[1], in_sip + 50]
    assert {item["held_units"] for item in shown["installments"] if item["status"] != "POSTED"} == {None}


def test_the_next_purchase_moves_on_when_it_is_skipped(api):
    sip = show(api, create(api)["id"])
    first = sip["next_purchase"]
    assert (first["date"], sip["skipped_before"]) == (sip["next_date"], [])
    skipped = patch_item(api, sip, first["date"], skipped=True)
    assert skipped["next_purchase"]["date"] > first["date"]
    assert [item["id"] for item in skipped["skipped_before"]] == [first["id"]]
    back = patch_item(api, skipped, first["date"], skipped=False)
    assert (back["next_purchase"], back["skipped_before"]) == (first, [])
    assert patch(api, back, status="PAUSED")["next_purchase"] is None


def test_weekends_of_a_daily_sip_are_not_shown_as_skipped(api, set_today):
    set_today(date(2024, 1, 12))  # a Friday
    sip = create(api, start_date="2024-01-12", interval_unit="DAY", end_date=None)
    shown = show(api, sip["id"])
    assert (shown["next_purchase"]["date"], shown["skipped_before"]) == ("2024-01-15", [])
