"""The holdings of a family together, checked by hand.

Asha holds 100 units of Alpha bought at 10 (worth 3000 today), and a gold coin.
Ravi holds 50 units of Alpha bought at 20 (worth 1500 today) and 20 units of Beta bought at 50 (worth 800 today).
"""

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.models import Families, FamilyMembers
from tests.conftest import auth_headers
from tests.helpers import write_navs


@pytest.fixture
def ravi(make_user):
    user = make_user("ravi@example.com", first_name="Ravi", last_name="Sharma", username="ravi")
    client = TestClient(app, headers=auth_headers(user))
    client.user = user
    return client


def buy(client, scheme, on, amount):
    details = {"scheme_code": scheme, "txn_type": "BUY", "txn_date": on, "amount": amount}
    assert client.post("/transactions", json=details).status_code == 201


@pytest.fixture
def household(api, user, ravi, make_fund, db):
    """Ids of the two members."""
    make_fund(100, "Alpha Fund", nav="30")
    make_fund(200, "Beta Fund", nav="40", category="Debt Scheme")
    write_navs(100, {"2019-01-31": "10", "2021-01-29": "20", "2024-01-31": "30"})
    write_navs(200, {"2019-01-31": "50", "2024-01-31": "40"})
    buy(api, 100, "2019-01-31", "1000")
    buy(ravi, 100, "2021-01-29", "1000")
    buy(ravi, 200, "2019-01-31", "1000")
    family = Families(name="Sharma")
    db.add(family)
    db.flush()
    members = [
        FamilyMembers(family_id=family.id, user_id=user.id, role="OWNER"),
        FamilyMembers(family_id=family.id, user_id=ravi.user.id, role="MEMBER"),
    ]
    db.add_all(members)
    db.commit()
    return {"asha": members[0].public_id, "ravi": members[1].public_id}


def get(client, path, **params):
    response = client.get(f"/family/{path}", params=params)
    assert response.status_code == 200, response.text
    return response.json()


def test_the_totals_add_up(api, household):
    summary = get(api, "summary")
    assert (summary["total"]["invested"], summary["total"]["value"]) == ("3000.00", "5300.00")
    assert summary["total"]["total_gain"] == "2300.00"
    assert summary["holding_count"] == 2  # Alpha counts once
    asha, ravi = summary["members"]
    assert (asha["name"], asha["totals"]["value"], asha["is_you"]) == ("Asha", "3000.00", True)
    assert (ravi["name"], ravi["totals"]["value"], ravi["holding_count"]) == ("Ravi Sharma", "2300.00", 2)
    assert float(asha["share"]) + float(ravi["share"]) == pytest.approx(1)


def test_everybody_sees_the_same(api, ravi, household):
    assert get(api, "holdings") == get(ravi, "holdings")
    assert get(api, "summary")["total"] == get(ravi, "summary")["total"]


def test_a_fund_that_two_people_hold_is_one_holding(api, household):
    alpha, beta = get(api, "holdings")["items"]
    assert (alpha["name"], alpha["units"], alpha["invested"], alpha["value"]) == (
        "Alpha Fund",
        "150.000000",
        "2000.00",
        "4500.00",
    )
    assert [(who["name"], who["units"], who["value"]) for who in alpha["holders"]] == [
        ("Asha", "100.000000", "3000.00"),
        ("Ravi Sharma", "50.000000", "1500.00"),
    ]
    assert [who["name"] for who in beta["holders"]] == ["Ravi Sharma"]
    assert float(alpha["share"]) + float(beta["share"]) == pytest.approx(1)


def test_one_member_can_be_picked(api, ravi, household):
    page = get(api, "holdings", member=household["ravi"])
    assert [(item["name"], item["value"]) for item in page["items"]] == [
        ("Alpha Fund", "1500.00"),
        ("Beta Fund", "800.00"),
    ]
    summary = get(api, "summary", member=household["ravi"])
    assert [member["name"] for member in summary["members"]] == ["Ravi Sharma"]
    assert summary["total"] == ravi.get("/portfolio/summary").json()["total"]
    both = get(api, "holdings", member=[household["asha"], household["ravi"]])
    assert both == get(api, "holdings")
    assert api.get("/family/holdings", params={"member": "somebody"}).status_code == 404


def test_search_sort_and_pages(api, household):
    assert [item["name"] for item in get(api, "holdings", q="beta")["items"]] == ["Beta Fund"]
    assert [item["name"] for item in get(api, "holdings", sort="name", ascending=True)["items"]] == [
        "Alpha Fund",
        "Beta Fund",
    ]
    second = get(api, "holdings", limit=1, offset=1)
    assert (second["total"], [item["name"] for item in second["items"]]) == (2, ["Beta Fund"])
    assert api.get("/family/holdings", params={"limit": 31}).status_code == 422


def test_the_split_and_the_graph_cover_everybody(api, household):
    split = get(api, "allocation")
    assert [(part["name"], part["value"]) for part in split["holding"]] == [
        ("Alpha Fund", "4500.00"),
        ("Beta Fund", "800.00"),
    ]
    points = get(api, "timeline")["points"]
    assert (points[0]["date"], points[0]["invested"]) == ("2019-01-31", 2000.0)
    assert (points[-1]["invested"], points[-1]["value"]) == (3000.0, 5300.0)
    only = get(api, "timeline", member=household["asha"])["points"]
    assert only[-1]["value"] == 3000.0


def test_other_assets_have_no_link_and_accounts_stay_private(api, ravi, household, add_account):
    add_account("Ravi's secret account", "99999", client=ravi)
    values = {
        "institution": "HDFC Bank",
        "amount": "1000",
        "rate": "7",
        "start_date": "2023-01-31",
        "maturity_date": "2025-01-31",
    }
    response = ravi.post("/investments", json={"type": "BANK_FD", "values": values})
    assert response.status_code == 201, response.text
    answer = api.get("/family/holdings")
    deposit = next(item for item in answer.json()["items"] if item["asset_type"] == "INVESTMENT")
    assert deposit["ref"] is None
    assert response.json()["id"] not in answer.text
    for path in ("summary", "holdings", "allocation", "timeline"):
        assert "secret" not in api.get(f"/family/{path}").text


def test_leaving_ends_the_view_at_once(api, ravi, household):
    ravi.delete(f"/family/members/{household['ravi']}")
    assert get(api, "summary")["total"]["value"] == "3000.00"
    assert ravi.get("/family/holdings").status_code == 404


def test_the_own_portfolio_is_unchanged(api, household):
    assert api.get("/portfolio/summary").json()["total"]["value"] == "3000.00"


def test_an_empty_family(api):
    api.post("/family", json={"name": "Sharma"})
    assert get(api, "summary")["total"]["value"] == "0.00"
    assert get(api, "holdings")["items"] == []
    assert get(api, "timeline")["points"] == []
