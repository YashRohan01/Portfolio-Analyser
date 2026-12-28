"""What each member keeps from the family: whole investments and single transactions, by hand on round numbers.

Asha holds 100 units of Alpha bought at 10 and 50 bought at 20, worth 30 each today, and a deposit account.
Ravi holds 50 units of Alpha bought at 20.
"""

from datetime import date, timedelta
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient

from app.calculations.ledger import Trade
from app.calculations.parting import part
from app.main import app
from app.models import Families, FamilyMembers, FamilyPrivacy
from app.services import family_privacy_service, portfolio_service
from app.services.contracts import Visibility
from tests.conftest import auth_headers
from tests.helpers import TODAY, D, rows, write_navs
from tests.test_stocks import ACME, chart, chart_url, weekdays

SHOWN, HIDDEN, LEFT_OUT = Visibility


@pytest.fixture
def ravi(make_user):
    user = make_user("ravi@example.com", first_name="Ravi", last_name="Sharma", username="ravi")
    client = TestClient(app, headers=auth_headers(user))
    client.user = user
    return client


@pytest.fixture
def meera(make_user, household, db):
    """A third person in the family."""
    user = make_user("meera@example.com", first_name="Meera", username="meera")
    db.add(FamilyMembers(family_id=db.query(Families).one().id, user_id=user.id, role="MEMBER"))
    db.commit()
    client = TestClient(app, headers=auth_headers(user))
    client.user = user
    return client


@pytest.fixture
def yahoo(network):
    splits, dividends = {date(2024, 1, 15): (5, 1)}, {date(2023, 6, 1): 2.0, date(2024, 1, 25): 1.5}
    network.get(chart_url(), json=chart(weekdays(date(2023, 1, 2), TODAY), splits=splits, dividends=dividends))


def trade(client, on, amount, txn_type="BUY", scheme=100) -> str:
    details = {"scheme_code": scheme, "txn_type": txn_type, "txn_date": on, "amount": amount}
    response = client.post("/transactions", json=details)
    assert response.status_code == 201, response.text
    return response.json()["id"]


@pytest.fixture
def household(api, user, ravi, make_fund, db):
    make_fund(100, "Alpha Fund", nav="30")
    make_fund(200, "Beta Fund", nav="40", category="Debt Scheme")
    write_navs(100, {"2019-01-31": "10", "2021-01-29": "20", "2024-01-31": "30"})
    write_navs(200, {"2019-01-31": "50", "2024-01-31": "40"})
    found = {"first": trade(api, "2019-01-31", "1000"), "second": trade(api, "2021-01-29", "1000")}
    trade(ravi, "2021-01-29", "1000")
    family = Families(name="Sharma")
    db.add(family)
    db.flush()
    db.add_all(
        FamilyMembers(family_id=family.id, user_id=who.id, role=role)
        for who, role in ((user, "OWNER"), (ravi.user, "MEMBER"))
    )
    db.commit()
    return found


def get(client, path, **params):
    response = client.get(f"/family/{path}", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def keep(client, level, **what):
    response = client.put("/family/privacy", json={"level": level, **what})
    assert response.status_code == 204, response.text


def id_of(client, name) -> str:
    return next(who["id"] for who in client.get("/family").json()["family"]["members"] if who["name"] == name)


def money(totals) -> tuple[str, str]:
    return totals["invested"], totals["value"]


def names(client) -> list[str]:
    return [item["name"] for item in get(client, "holdings")["items"]]


def everything_sent(client) -> str:
    """All that a member can read about the family's money."""
    paths = ("summary", "holdings", "allocation", "timeline")
    return "".join(client.get(f"/family/{path}").text for path in paths)


# ---------- A whole investment ----------


def test_everything_is_shown_until_somebody_hides_it(ravi, household):
    assert money(get(ravi, "summary")["total"]) == ("3000.00", "6000.00")
    assert names(ravi) == ["Alpha Fund"]


def test_hiding_only_the_item_keeps_the_amount_without_a_name(api, ravi, household):
    trade(api, "2019-01-31", "1000", scheme=200)  # 20 units, worth 800
    before = get(ravi, "summary")
    keep(api, "HIDDEN", scheme_codes=[200])
    after = get(ravi, "summary")
    assert after["total"] == before["total"]
    asha = next(who for who in after["members"] if who["name"] == "Asha")
    assert money(asha["totals"]) == ("3000.00", "5300.00")
    alpha, private = get(ravi, "holdings")["items"]
    assert (private["name"], private["asset_type"], private["value"]) == ("Private investments", "PRIVATE", "800.00")
    assert [private[key] for key in ("ref", "units", "price", "price_date")] == [None] * 4
    assert [who["units"] for who in private["holders"]] == [None]
    sent = everything_sent(ravi)
    assert "Beta" not in sent and "Debt" not in sent
    assert get(ravi, "timeline")["points"][-1]["value"] == 6800


def test_leaving_the_amount_out_leaves_no_trace(api, ravi, household):
    before = everything_sent(ravi)
    trade(api, "2019-01-31", "1000", scheme=200)
    assert everything_sent(ravi) != before
    keep(api, "LEFT_OUT", scheme_codes=[200])
    assert everything_sent(ravi) == before


def test_a_filter_by_kind_does_not_say_what_is_hidden(api, ravi, household):
    trade(api, "2019-01-31", "1000", scheme=200)
    keep(api, "HIDDEN", scheme_codes=[200])
    page = get(ravi, "holdings", asset_type="MUTUAL_FUND")
    assert [item["name"] for item in page["items"]] == ["Alpha Fund"]
    assert page["held"] == 1
    assert get(ravi, "holdings", q="beta")["total"] == 0


def test_several_hidden_investments_are_one_amount(api, ravi, household):
    trade(api, "2019-01-31", "1000", scheme=200)
    keep(api, "HIDDEN", scheme_codes=[100, 200])
    keep(ravi, "HIDDEN", scheme_codes=[100])
    [private] = get(api, "holdings")["items"]
    assert private["value"] == "6800.00"
    assert [(who["name"], who["value"]) for who in private["holders"]] == [
        ("Asha", "5300.00"),
        ("Ravi Sharma", "1500.00"),
    ]
    assert [who["holding_count"] for who in get(api, "summary")["members"]] == [1, 1]


def test_only_the_own_part_of_a_shared_fund_is_hidden(api, ravi, household):
    keep(api, "LEFT_OUT", scheme_codes=[100])
    [alpha] = get(ravi, "holdings")["items"]
    assert [(who["name"], who["value"]) for who in alpha["holders"]] == [("Ravi Sharma", "1500.00")]


def test_the_own_portfolio_and_the_choice_stay_private(api, ravi, household):
    before = api.get("/portfolio/summary").json()
    keep(api, "LEFT_OUT", scheme_codes=[100])
    assert api.get("/portfolio/summary").json() == before
    assert get(api, "holdings") == get(ravi, "holdings")  # the user sees what the family sees
    assert get(ravi, "privacy")["items"][0]["level"] == "SHOWN"


def test_later_purchases_of_a_hidden_fund_are_hidden_too(api, ravi, household):
    keep(api, "LEFT_OUT", scheme_codes=[100])
    before = everything_sent(ravi)
    trade(api, "2021-01-29", "5000")
    assert everything_sent(ravi) == before


# ---------- One transaction ----------


@pytest.mark.parametrize("level, total, mine", [("HIDDEN", "6000.00", "4500.00"), ("LEFT_OUT", "4500.00", "3000.00")])
def test_one_purchase_can_be_kept_back(api, ravi, household, level, total, mine):
    keep(api, level, transaction_ids=[household["second"]])
    summary = get(ravi, "summary")
    assert summary["total"]["value"] == total
    assert next(who for who in summary["members"] if who["name"] == "Asha")["totals"]["value"] == mine
    alpha = next(item for item in get(ravi, "holdings")["items"] if item["name"] == "Alpha Fund")
    assert (alpha["holders"][0]["units"], alpha["holders"][0]["invested"]) == ("100.000000", "1000.00")


def test_the_stricter_of_the_two_counts(api, ravi, household):
    keep(api, "HIDDEN", scheme_codes=[100])
    keep(api, "LEFT_OUT", transaction_ids=[household["second"]])
    private = next(item for item in get(ravi, "holdings")["items"] if item["asset_type"] == "PRIVATE")
    assert private["value"] == "3000.00"
    keep(api, "SHOWN", scheme_codes=[100])
    assert get(ravi, "summary")["total"]["value"] == "4500.00"


def test_a_hidden_sale_takes_the_units_it_sold_along(api, ravi, household):
    sale = trade(api, "2024-01-31", "1200", "SELL")  # 40 of the first 100 units, bought for 400
    with_sale = get(ravi, "summary")["total"]
    assert (with_sale["value"], with_sale["realised_gain"]) == ("4800.00", "800.00")
    keep(api, "LEFT_OUT", transaction_ids=[sale])
    without = get(ravi, "summary")["total"]
    assert (without["invested"], without["value"], without["realised_gain"]) == ("2600.00", "4800.00", "0.00")


def test_a_deleted_transaction_comes_back_hidden(api, ravi, household):
    keep(api, "LEFT_OUT", transaction_ids=[household["second"]])
    hidden = everything_sent(ravi)
    assert api.delete(f"/transactions/{household['second']}").status_code == 204
    [deleted, hid, *_] = rows(api, "/activity")
    assert (hid["title"], hid["about"]) == ("Hid a transaction from your family", "FAMILY")
    plan = api.post("/activity/undo/check", json={"ids": [deleted["id"]]}).json()
    done = api.post("/activity/undo", json={"ids": [deleted["id"]], "later_count": plan["later_count"]})
    assert done.status_code == 200, done.text
    assert everything_sent(ravi) == hidden


def test_the_history_names_what_was_hidden(api, household):
    keep(api, "HIDDEN", scheme_codes=[100])
    keep(api, "LEFT_OUT", scheme_codes=[100])
    keep(api, "SHOWN", scheme_codes=[100])
    fund = "Alpha Fund - Direct Plan - Growth"
    said = [(item["title"], item["detail"]) for item in rows(api, "/activity")[:3]]
    assert [(title.replace(fund, "Alpha Fund"), detail) for title, detail in said] == [
        ("Showed Alpha Fund to your family again", None),
        ("Hid Alpha Fund from your family", "Its amount is left out too"),
        ("Hid Alpha Fund from your family", "Its amount still counts"),
    ]


# ---------- One person in the family ----------


def worth(client) -> str:
    return get(client, "summary")["total"]["value"]


def test_something_can_be_hidden_from_one_person_only(api, ravi, meera, household):
    before = everything_sent(meera)
    keep(api, "LEFT_OUT", scheme_codes=[100], member_id=id_of(api, "Ravi Sharma"))
    assert (worth(ravi), worth(meera), worth(api)) == ("1500.00", "6000.00", "6000.00")
    assert everything_sent(meera) == before
    [alpha] = get(ravi, "holdings")["items"]
    assert [who["name"] for who in alpha["holders"]] == ["Ravi Sharma"]
    assert get(ravi, "timeline")["points"][-1]["value"] == 1500


def test_something_can_be_shown_to_one_person_only(api, ravi, meera, household):
    trade(api, "2019-01-31", "1000", scheme=200)
    keep(api, "HIDDEN", scheme_codes=[200])
    keep(api, "SHOWN", scheme_codes=[200], member_id=id_of(api, "Meera"))
    assert "Beta" in everything_sent(meera)
    assert "Beta" not in everything_sent(ravi)
    assert "Beta" not in everything_sent(api)  # of herself she sees what she chose for everybody


def test_one_purchase_can_be_kept_from_one_person(api, ravi, meera, household):
    second = household["second"]
    keep(api, "LEFT_OUT", transaction_ids=[second])
    keep(api, "SHOWN", transaction_ids=[second], member_id=id_of(api, "Ravi Sharma"))
    assert (worth(ravi), worth(meera)) == ("6000.00", "4500.00")
    keep(api, "HIDDEN", scheme_codes=[100], member_id=id_of(api, "Ravi Sharma"))
    assert names(ravi) == ["Private investments", "Alpha Fund"]  # the stricter of what counts for Ravi


def test_what_everybody_sees_takes_the_own_choice_back(api, ravi, household, db):
    ravis = id_of(api, "Ravi Sharma")
    keep(api, "SHOWN", scheme_codes=[100], member_id=ravis)  # as everybody already
    assert db.query(FamilyPrivacy).count() == 0
    keep(api, "HIDDEN", scheme_codes=[100], member_id=ravis)
    keep(api, "LEFT_OUT", scheme_codes=[100])
    assert worth(ravi) == "6000.00"
    keep(api, "LEFT_OUT", scheme_codes=[100], member_id=ravis)
    assert worth(ravi) == "1500.00"
    keep(api, "SHOWN", scheme_codes=[100])  # and from then on Ravi follows
    assert (names(ravi), db.query(FamilyPrivacy).count()) == (["Alpha Fund"], 0)


def test_somebody_who_comes_back_sees_no_more_than_before(api, ravi, household, db):
    keep(api, "LEFT_OUT", scheme_codes=[100], member_id=id_of(api, "Ravi Sharma"))
    row = db.query(FamilyMembers).filter_by(user_id=ravi.user.id).one()
    family = row.family_id
    assert api.delete(f"/family/members/{row.public_id}").status_code == 204
    assert get(api, "privacy")["items"][0]["differs"] == []
    db.add(FamilyMembers(family_id=family, user_id=ravi.user.id, role="MEMBER"))
    db.commit()
    assert worth(ravi) == "1500.00"


def test_the_settings_say_for_whom_it_differs(api, ravi, meera, household):
    ravis, meeras = id_of(api, "Ravi Sharma"), id_of(api, "Meera")
    keep(api, "HIDDEN", scheme_codes=[100])
    keep(api, "LEFT_OUT", scheme_codes=[100], member_id=ravis)
    keep(api, "LEFT_OUT", transaction_ids=[household["first"]], member_id=meeras)
    [alpha] = get(api, "privacy")["items"]
    assert (alpha["level"], alpha["level_for_all"], alpha["kept_transactions"]) == ("HIDDEN", "HIDDEN", 0)
    assert {who["member_id"]: who["level"] for who in alpha["differs"]} == {ravis: "LEFT_OUT", meeras: "HIDDEN"}
    page = get(api, "privacy", member=ravis)
    assert (page["hidden"], page["left_out"]) == ("0.00", "4500.00")
    assert (page["items"][0]["level"], page["items"][0]["level_for_all"]) == ("LEFT_OUT", "HIDDEN")
    assert get(api, "privacy", member=ravis, level="HIDDEN")["total"] == 0
    assert get(api, "privacy", member=meeras)["items"][0]["kept_transactions"] == 1
    of_alpha = {"asset_type": "MUTUAL_FUND", "ref": "100"}
    listed = get(api, "privacy/transactions", **of_alpha, member=meeras)
    assert [(item["level"], item["level_for_all"]) for item in listed["items"]] == [
        ("SHOWN", "SHOWN"),
        ("LEFT_OUT", "SHOWN"),
    ]
    listed = get(api, "privacy/transactions", **of_alpha)
    assert [item["differs"] for item in listed["items"]] == [[], [{"member_id": meeras, "level": "LEFT_OUT"}]]
    assert get(api, "privacy/transactions", **of_alpha, member=ravis)["level"] == "LEFT_OUT"


def test_nobody_learns_what_is_kept_from_them(api, ravi, household):
    keep(api, "LEFT_OUT", scheme_codes=[100], member_id=id_of(api, "Ravi Sharma"))
    own = get(ravi, "privacy")["items"][0]
    assert (own["level"], own["differs"]) == ("SHOWN", [])


def test_only_others_in_the_own_family_can_be_chosen(api, ravi, household, make_user, db):
    stranger = make_user("dev@example.com", first_name="Dev", username="dev")
    other = Families(name="Other")
    db.add(other)
    db.flush()
    place = FamilyMembers(family_id=other.id, user_id=stranger.id, role="OWNER")
    db.add(place)
    db.commit()
    for member in (place.public_id, id_of(api, "Asha"), "nobody"):
        body = {"level": "HIDDEN", "scheme_codes": [100], "member_id": member}
        assert api.put("/family/privacy", json=body).status_code == 404
        assert api.get("/family/privacy", params={"member": member}).status_code == 404
        of_alpha = {"asset_type": "MUTUAL_FUND", "ref": "100", "member": member}
        assert api.get("/family/privacy/transactions", params=of_alpha).status_code == 404
    assert db.query(FamilyPrivacy).count() == 0


def test_the_history_says_from_whom(api, ravi, household, db):
    ravis = id_of(api, "Ravi Sharma")
    keep(api, "HIDDEN", scheme_codes=[100], member_id=ravis)
    hidden = everything_sent(ravi)
    keep(api, "SHOWN", scheme_codes=[100], member_id=ravis)
    keep(api, "HIDDEN", scheme_codes=[100])
    keep(api, "SHOWN", scheme_codes=[100], member_id=ravis)
    fund = "Alpha Fund - Direct Plan - Growth"
    [shown, hid_from_all, same, hid] = rows(api, "/activity")[:4]
    assert [item["title"].replace(fund, "Alpha Fund") for item in (shown, same, hid)] == [
        "Showed Alpha Fund to Ravi Sharma",
        "Let Ravi Sharma see the same of Alpha Fund as everybody",
        "Hid Alpha Fund from Ravi Sharma",
    ]
    ids = [item["id"] for item in (shown, hid_from_all, same)]
    plan = api.post("/activity/undo/check", json={"ids": ids}).json()
    done = api.post("/activity/undo", json={"ids": ids, "later_count": plan["later_count"]})
    assert done.status_code == 200, done.text
    assert everything_sent(ravi) == hidden


# ---------- Other assets ----------


def add_asset(client, kind, **values) -> str:
    response = client.post("/investments", json={"type": kind, "values": values})
    assert response.status_code == 201, response.text
    return response.json()["id"]


def add_entry(client, investment, **entry) -> None:
    response = client.post(f"/investments/{investment}/entries", json=entry)
    assert response.status_code in (200, 201, 204), response.text


def test_a_purchase_of_gold_can_be_kept_back(api, ravi, household):
    gold = add_asset(api, "GOLD_COIN", bought_on="2024-01-31", quantity="10", price="5500", charges="0", purity="24K")
    add_entry(api, gold, kind="BUY", entry_date="2024-01-31", quantity="2", price="5500")
    entries = rows(api, "/family/privacy/transactions", asset_type="INVESTMENT", ref=gold)
    small = next(item for item in entries if item["units"] == "2.000000")
    keep(api, "LEFT_OUT", entry_ids=[small["id"]])
    assert get(ravi, "summary")["total"]["value"] == "61000.00"  # 6000 of Alpha and 55000 of gold


def test_a_deposit_is_hidden_as_a_whole(api, ravi, household):
    values = {"start_date": "2023-01-31", "maturity_date": "2025-01-31", "amount": "10000", "rate": "7"}
    deposit = add_asset(api, "BANK_FD", institution="HDFC Bank", **values)
    row = next(item for item in get(api, "privacy")["items"] if item["ref"] == deposit)
    assert row["by_transaction"] is False
    assert "HDFC" in everything_sent(ravi)
    keep(api, "HIDDEN", investment_ids=[deposit])
    assert "HDFC" not in everything_sent(ravi)


def adds_up(whole, parts) -> None:
    """The parts of a holding are the whole of it, today and on any day before."""
    for name in ("invested", "value", "realised", "income", "gain"):
        assert sum(getattr(item, name) for item in parts.values()) == pytest.approx(getattr(whole, name)), name
    assert sum(len(item.flows) for item in parts.values()) >= len(whole.flows)
    first = min(flow.on for flow in whole.flows)
    for days in range(0, (TODAY - first).days + 1, 9):
        past = [item.snapshot_on(first + timedelta(days)) for item in parts.values()]
        then = whole.snapshot_on(first + timedelta(days))
        assert sum(one.value for one in past) == pytest.approx(then.value)
        assert sum(one.invested for one in past) == pytest.approx(then.invested)
        assert all(one.value >= 0 and one.invested >= 0 for one in past)


def test_one_payment_into_an_account_takes_its_share_of_the_growth(api, user, db, household):
    """1000 grows to 1500, then 500 joins it. So the 500 is a quarter of what the account is worth from then on."""
    fund = add_asset(api, "CHIT_FUND", invested_on="2023-01-31", first_amount="1000")
    add_entry(api, fund, kind="VALUE", entry_date="2023-06-30", amount="1500")
    add_entry(api, fund, kind="DEPOSIT", entry_date="2023-06-30", amount="500")
    add_entry(api, fund, kind="VALUE", entry_date="2023-12-29", amount="4000")
    add_entry(api, fund, kind="INCOME", entry_date="2024-01-08", amount="70")
    add_entry(api, fund, kind="WITHDRAW", entry_date="2024-01-10", amount="1000")
    [whole] = portfolio_service.positions(db, user.id, "INVESTMENT")
    joined = next(flow for flow in whole.flows if flow.amount == 500).entry_id
    parts = whole.parted(lambda entry: LEFT_OUT if entry == joined else SHOWN)
    assert parts[LEFT_OUT].value == pytest.approx(D(1000))  # a quarter of 4000, and what was taken came from the 1000
    assert parts[SHOWN].value == pytest.approx(D(2000))
    adds_up(whole, parts)


@pytest.mark.parametrize("closed", [False, True])
def test_an_account_with_interest_adds_up(api, user, db, household, closed):
    ppf = add_asset(api, "PPF", institution="SBI", start_date="2020-04-10", balance="50000", balance_on="2020-04-10")
    for year, amount in ((2021, "20000"), (2022, "30000"), (2023, "10000")):
        add_entry(api, ppf, kind="DEPOSIT", entry_date=f"{year}-05-03", amount=amount)
    add_entry(api, ppf, kind="DEPOSIT", entry_date="2022-08-05", amount="1000", monthly=True)
    add_entry(api, ppf, kind="WITHDRAW", entry_date="2023-09-01", amount="60000")
    if closed:
        close = api.put(f"/investments/{ppf}/closing", json={"closed_on": "2024-01-15", "amount": "90000"})
        assert close.status_code == 204, close.text
    [whole] = portfolio_service.positions(db, user.id, "INVESTMENT")
    monthly = next(flow.entry_id for flow in whole.flows if flow.amount == 1000)
    taken = next(flow.entry_id for flow in whole.flows if flow.amount == -60000)
    adds_up(whole, whole.parted(lambda entry: {monthly: HIDDEN, taken: LEFT_OUT}.get(entry, SHOWN)))


def test_a_share_with_splits_and_dividends_adds_up(api, ravi, user, db, household, yahoo):
    def trade_shares(on, quantity, txn_type="BUY") -> str:
        trade = {"symbol": ACME, "txn_type": txn_type, "trade_date": on, "quantity": quantity, "price": "100"}
        response = api.post("/stocks/transactions", json={**trade, "charges": "10"})
        assert response.status_code == 201, response.text
        return response.json()["id"]

    trade_shares("2023-03-01", 10)
    second = trade_shares("2023-05-02", 10)
    trade_shares("2024-01-20", 60, "SELL")
    [whole] = portfolio_service.positions(db, user.id, "STOCK")
    [listed] = [
        item for item in get(api, "privacy/transactions", asset_type="STOCK", ref=ACME)["items"] if item["id"] == second
    ]
    assert (listed["units"], listed["amount"]) == ("10.000000", "1010.00")
    keep(api, "HIDDEN", stock_transaction_ids=[second])
    parts = family_privacy_service.parts(whole, family_privacy_service.choices_of(db, [user.id])[user.id])
    assert {level: item.units for level, item in parts.items()} == {HIDDEN: 40, SHOWN: 0}
    adds_up(whole, parts)
    keep(api, "LEFT_OUT", symbols=[ACME])
    assert "Acme" not in everything_sent(ravi)


# ---------- The arithmetic ----------


def test_parts_add_up_and_never_sell_what_they_do_not_have():
    def on(number):
        return date(2024, 1, number)

    trades = [
        Trade(1, "BUY", on(1), D(10), D(100)),
        Trade(2, "BUY", on(2), D(10), D(200)),
        Trade(3, "SELL", on(3), D(15), D(450)),
        Trade(4, "BUY", on(4), D(10), D(300)),
    ]
    levels = {2: HIDDEN, 3: SHOWN}
    parts = part(trades, lambda number: levels.get(number, SHOWN))
    assert [(t.id, t.units, t.amount) for t in sorted(parts[HIDDEN], key=lambda t: t.id)] == [
        (2, D(10), D(200)),
        (3, D(5), D(150)),
    ]
    assert sorted((t.id, t.units) for t in parts[SHOWN]) == [(1, D(10)), (3, D(10)), (4, D(10))]
    for kind in ("BUY", "SELL"):
        assert sum((t.amount for some in parts.values() for t in some if t.kind == kind), Decimal(0)) == sum(
            t.amount for t in trades if t.kind == kind
        )


# ---------- The settings ----------


def test_the_settings_list_what_the_user_has(api, household):
    trade(api, "2019-01-31", "1000", scheme=200)
    keep(api, "HIDDEN", scheme_codes=[200])
    keep(api, "LEFT_OUT", transaction_ids=[household["second"]])
    page = get(api, "privacy")
    assert (page["shown"], page["hidden"], page["left_out"]) == ("3000.00", "800.00", "1500.00")
    alpha, beta = page["items"]
    assert (alpha["level"], alpha["left_out"], alpha["kept_transactions"]) == ("SHOWN", "1500.00", 1)
    assert (beta["level"], beta["hidden"]) == ("HIDDEN", "800.00")
    assert [item["name"] for item in get(api, "privacy", level="LEFT_OUT")["items"]] == [alpha["name"]]
    assert [item["name"] for item in get(api, "privacy", q="beta")["items"]] == [beta["name"]]
    listed = get(api, "privacy/transactions", asset_type="MUTUAL_FUND", ref="100")
    assert [(item["id"], item["level"]) for item in listed["items"]] == [
        (household["second"], "LEFT_OUT"),
        (household["first"], "SHOWN"),
    ]


def test_the_settings_can_be_read_kind_by_kind(api, household, yahoo):
    trade(api, "2019-01-31", "1000", scheme=200)
    shares = {"symbol": ACME, "txn_type": "BUY", "trade_date": "2023-03-01", "quantity": 10, "price": "100"}
    assert api.post("/stocks/transactions", json={**shares, "charges": "0"}).status_code == 201
    add_asset(api, "PPF", institution="SBI", start_date="2020-04-10", balance="50000", balance_on="2020-04-10")
    term = {"start_date": "2023-01-31", "maturity_date": "2025-01-31", "amount": "10000", "rate": "7"}
    deposit = add_asset(api, "BANK_FD", institution="HDFC Bank", **term)
    keep(api, "HIDDEN", scheme_codes=[200])
    everything = get(api, "privacy")
    assert everything["held"] == 5
    keys = [kind["key"] for kind in everything["kinds"]]
    assert keys[:2] == ["MUTUAL_FUND", "STOCK"] and set(keys[2:]) == {"PPF", "BANK_FD"}
    funds = get(api, "privacy", kind="MUTUAL_FUND")
    assert (funds["held"], funds["total"], funds["hidden"]) == (2, 2, "800.00")
    assert funds["kinds"] == everything["kinds"]
    [fd] = get(api, "privacy", kind="BANK_FD")["items"]
    assert fd["ref"] == deposit
    assert get(api, "privacy", kind="BANK_FD")["hidden"] == "800.00"  # the totals are of everything
    assert get(api, "privacy", kind="PPF", q="alpha")["total"] == 0
    assert get(api, "privacy", kind="NPS")["held"] == 0


def test_it_can_be_set_before_joining_a_family(api, user, make_fund, db):
    make_fund()
    write_navs(100, {"2024-01-31": "30"})
    trade(api, "2024-01-31", "1000")
    keep(api, "HIDDEN", scheme_codes=[100])
    assert get(api, "privacy")["items"][0]["level"] == "HIDDEN"


def test_nobody_sets_or_reads_somebody_elses(api, ravi, household, db):
    trade(api, "2019-01-31", "1000", scheme=200)
    for what in ({"transaction_ids": [household["first"]]}, {"scheme_codes": [200]}, {"symbols": ["ACME.NS"]}):
        assert ravi.put("/family/privacy", json={"level": "SHOWN", **what}).status_code == 404
    assert db.query(FamilyPrivacy).count() == 0
    assert get(ravi, "privacy/transactions", asset_type="MUTUAL_FUND", ref="200")["total"] == 0
    assert "Beta" not in ravi.get("/family/privacy").text


@pytest.mark.parametrize(
    "body",
    [
        {"level": "HIDDEN"},
        {"level": "SECRET", "scheme_codes": [100]},
        {"level": "HIDDEN", "scheme_codes": [10**12]},
        {"level": "HIDDEN", "scheme_codes": list(range(1, 102))},
    ],
)
def test_a_request_that_makes_no_sense_is_refused(api, household, body):
    assert api.put("/family/privacy", json=body).status_code == 422
