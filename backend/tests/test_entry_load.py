"""The entry load that SIPs begun before August 2009 paid until 15 April 2019. The fund has a NAV of 10 every day."""

from datetime import date

import pytest

from app.calculations import entry_load
from tests.helpers import TODAY, D, weekday_navs, write_navs
from tests.test_sips import create, patch, patch_item, preview, row, show

OLD = {"amount": "2000", "start_date": "2009-06-10", "end_date": "2009-09-10", "entry_load": "2.25"}
LOADED, PLAIN = "195.599022", "200.000000"  # 2,000 / 10.225 and 2,000 / 10


@pytest.fixture(autouse=True)
def fund(make_fund, network):
    make_fund(100, "Alpha Fund", nav="10")
    write_navs(100, weekday_navs(date(2009, 1, 1), TODAY))
    network.get("https://api.mfapi.in/mf/100", json={"data": []})


def units(sip):
    return {item["units"] for item in sip["installments"]}


def test_a_unit_cost_more_than_the_nav_until_april_2019():
    assert entry_load.price_with(D("2.25"), D(40), date(2019, 4, 14)) == D("40.9")
    assert entry_load.price_with(D("2.25"), D(40), date(2019, 4, 15)) == 40
    assert entry_load.price_with(None, D(40), date(2008, 1, 1)) == 40


def test_all_purchases_of_an_old_sip_pay_it_and_count_as_invested(api):
    found = preview(api, **OLD)
    assert ({item["units"] for item in found["items"]}, found["past_amount"]) == ({LOADED}, "8000.00")
    sip = create(api, **OLD)
    assert (units(sip), D(sip["entry_load"]), sip["invested"]) == ({LOADED}, D("2.25"), "8000.00")
    assert row(sip, "2009-09-10")["nav"] == "10.000000"


def test_it_ends_in_april_2019(api):
    sip = create(api, **{**OLD, "end_date": "2019-05-10"})
    assert (row(sip, "2019-04-10")["units"], row(sip, "2019-05-10")["units"]) == (LOADED, PLAIN)


def test_a_sip_begun_later_never_pays_it(api):
    sip = create(api, **{**OLD, "start_date": "2009-08-01"})
    assert (units(sip), sip["entry_load"]) == ({PLAIN}, None)
    assert "before August 2009" in patch(api, sip, expected=422, entry_load="2.25")["detail"]


def test_adding_it_later_corrects_past_purchases_but_not_typed_ones(api):
    sip = create(api, **{**OLD, "entry_load": None})
    patch_item(api, sip, "2009-07-10", nav="12.5")
    patch_item(api, sip, "2009-08-10", units="195.6")
    patch(api, sip, entry_load="2.25")
    sip = show(api, sip["id"])
    days = ("2009-06-10", "2009-07-10", "2009-08-10", "2009-09-10")
    assert [row(sip, day)["units"] for day in days] == [LOADED, "160.000000", "195.600000", LOADED]
    patch(api, sip, entry_load="0")
    sip = show(api, sip["id"])
    assert (row(sip, "2009-06-10")["units"], sip["entry_load"]) == (PLAIN, None)


def test_a_fixed_quantity_costs_more(api):
    sip = create(api, **{**OLD, "amount": None, "quantity": "100"})
    assert (row(sip, "2009-06-10")["amount"], row(sip, "2009-06-10")["units"]) == ("1022.50", "100.000000")


def test_editing_one_purchase_on_the_transactions_page_keeps_it(api):
    sip = create(api, **OLD)
    edit = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2009-06-10", "amount": "4000"}
    changed = api.put(f"/transactions/{row(sip, '2009-06-10')['transaction_id']}", json=edit).json()
    assert changed["units"] == "391.198044"
