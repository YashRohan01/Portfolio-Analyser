"""Rows are known by random ids outside, and nobody reaches the rows of somebody else."""

import re

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, text

from app.core.security import decode_access_token
from app.db.base import Base
from app.main import app
from app.models import Accounts, Transactions
from app.models.public_id import HasPublicId
from app.routers.public_ids import PublicIdRoute
from app.schemas import ids
from app.schemas.accounts import AccountOut
from tests.conftest import PASSWORD, auth_headers
from tests.helpers import weekday_navs, write_navs
from tests.test_access import OPEN, endpoints

PUBLIC = re.compile(r"[A-Za-z0-9_-]{22}")
# Numbers that say nothing about anybody: AMFI's own code of a fund, printed on every statement
CODES = {"scheme_code"}


@pytest.fixture
def everything(api, add_account, add_entry, make_fund, make_user, db):
    """One of each kind of row, with its path."""
    from datetime import date

    make_fund()
    write_navs(100, weekday_navs(date(2023, 10, 2), date(2024, 1, 31)))
    hdfc, icici = add_account(), add_account("ICICI")
    category = api.get("/categories").json()[0]["id"]
    entry = add_entry(hdfc, payee="Ramesh", category_id=category, remember="ALWAYS")
    add_entry(hdfc, kind="TRANSFER", to_account_id=icici["id"])
    bought = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2024-01-10", "amount": "1000"}
    transaction = api.post("/transactions", json={**bought, "account_id": hdfc["id"]}).json()
    plan = {"scheme_code": 100, "amount": "500", "interval_count": 1, "interval_unit": "MONTH"}
    sip = api.post("/sips", json={**plan, "start_date": "2023-12-05", "account_id": hdfc["id"]}).json()
    [installment, *_] = api.get(f"/sips/{sip['id']}/installments").json()["items"]
    values = {"bought_on": "2023-01-31", "quantity": "10", "price": "5500", "charges": "1650", "purity": "24K"}
    gold = api.post("/investments", json={"type": "GOLD_COIN", "values": values, "account_id": hdfc["id"]})
    assert gold.status_code == 201, gold.text
    investment = gold.json()
    [holding_entry, *_] = api.get(f"/investments/{investment['id']}/entries").json()["items"]
    loan = {"name": "Car", "emi": "8000", "emi_day": 3, "account_id": hdfc["id"], "owed": "90000", "on": "2024-01-01"}
    assert api.post("/loans", json=loan).status_code == 204
    csv = "Date,Narration,Debit,Credit,Balance\n05/01/24,UPI/1/TEA STALL/x,20,,980\n06/01/24,UPI/2/ACME/x,,50,1030\n"
    file = {"file": ("jan.csv", csv.encode(), "text/csv")}
    statement = api.post("/statements", data={"account_id": icici["id"]}, files=file)
    assert statement.status_code == 201, statement.text
    member = api.post("/family", json={"name": "Sharma"}).json()["family"]["members"][0]
    make_user("meera@example.com", username="meera")
    invite = api.post("/family/invites", json={"who": "meera"})
    assert invite.status_code == 201, invite.text
    return {
        "member_id": member["id"],
        "invite_id": invite.json()["id"],
        "account_id": hdfc["id"],
        "entry_id": {"entries": entry["id"], "investments": holding_entry["id"]},
        "category_id": category,
        "rule_id": api.get("/rules").json()["items"][0]["id"],
        "transaction_id": transaction["id"],
        "sip_id": sip["id"],
        "installment_id": installment["id"],
        "investment_id": investment["id"],
        "loan_id": api.get("/loans").json()[0]["id"],
        "statement_id": statement.json()["id"],
    }


def path_with(path: str, found: dict) -> str:
    def value(match: re.Match) -> str:
        known = found.get(match[1], {"scheme_code": 100, "symbol": "ACME.NS", "isin": "INE000A01010"}.get(match[1]))
        return str(known[path.split("/")[1]] if isinstance(known, dict) else known)

    return re.sub(r"{(\w+)}", value, path)


# ---------- What the browser sees ----------


def test_every_row_gets_its_own_random_id(api, db, add_account):
    seen = [add_account(f"Account {number}")["id"] for number in range(20)]
    assert len(set(seen)) == 20
    assert all(PUBLIC.fullmatch(item) for item in seen)
    assert seen == db.scalars(select(Accounts.public_id).order_by(Accounts.id)).all()


def ids_in(value, name="", where=""):
    if isinstance(value, dict):
        for key, inside in value.items():
            yield from ids_in(inside, key, f"{where}.{key}")
    elif isinstance(value, list):
        for inside in value:
            yield from ids_in(inside, name, where)
    elif value is not None and (name in ("id", "ids", "ref", "options") or name.endswith(("_id", "_ids"))):
        yield where, value


def test_no_answer_holds_the_number_of_a_row(api, everything):
    """Asks every address that can be read, and looks at every id in what comes back."""
    seen = 0
    for method, path in endpoints():
        if method != "GET" or (method, path) in OPEN or path.startswith(("/stocks", "/portfolio/stocks", "/logos")):
            continue
        response = api.get(path_with(path, everything), params={"part": "ASK", "is_in": False, "key": "tea stall"})
        if response.status_code != 200 or "json" not in response.headers["content-type"]:
            continue
        for where, value in ids_in(response.json()):
            seen += 1
            assert isinstance(value, str), f"{path}{where} is {value!r}"
            assert PUBLIC.fullmatch(value) or value == "100", f"{path}{where} is {value!r}"
    assert seen > 40


def test_the_description_of_the_api_has_no_numeric_ids():
    schemas = app.openapi()["components"]["schemas"]
    for schema, details in schemas.items():
        for name, field in details.get("properties", {}).items():
            if (name == "id" or name.endswith(("_id", "_ids"))) and name not in CODES:
                assert '"integer"' not in str(field).replace("'", '"'), f"{schema}.{name}"
    for path, methods in app.openapi()["paths"].items():
        for operation in methods.values():
            for parameter in operation.get("parameters", []):
                if parameter["name"].endswith("_id"):
                    assert "integer" not in str(parameter["schema"]), f"{path} {parameter['name']}"


def test_the_token_does_not_say_which_number_the_user_has(client, user):
    token = client.post("/auth/login", data={"username": user.email, "password": PASSWORD}).json()["access_token"]
    assert decode_access_token(token)["sub"] == user.public_id


def test_a_forgotten_public_id_is_an_error_and_not_a_leak():
    account = ids.RowId.of("accounts", 7)
    with pytest.raises(ValueError, match="can't be sent out"):
        ids._write(account)
    assert "integer" not in str(AccountOut.model_json_schema()["properties"]["id"])


def test_routers_that_take_ids_all_swap_them():
    for route in app.routes:
        if re.search(r"{\w+_id}", getattr(route, "path", "")):
            assert isinstance(route, PublicIdRoute), route.path


# ---------- What comes in ----------


@pytest.mark.parametrize("wrong", ["1", "0", "-1", "a" * 22, "x" * 500, "1 OR 1=1", "'; DROP TABLE users; --", "%27"])
def test_guessed_ids_find_nothing(api, add_account, wrong):
    add_account()
    assert api.get(f"/accounts/{wrong}/history").status_code == 404
    assert api.get("/entries", params={"account_id": wrong}).status_code == 404
    entry = {"kind": "EXPENSE", "account_id": wrong, "amount": "5", "entry_date": "2024-01-31"}
    assert api.post("/entries", json=entry).status_code == 404


def test_the_number_of_a_row_is_refused(api, db, add_account):
    add_account()
    entry = {"kind": "EXPENSE", "account_id": db.scalar(select(Accounts.id)), "amount": "5", "entry_date": "2024-01-31"}
    assert api.post("/entries", json=entry).status_code == 422


def test_an_id_of_another_table_is_not_taken(api, everything):
    assert api.get(f"/accounts/{everything['category_id']}").status_code == 404


# ---------- Other people ----------


def test_nobody_reaches_a_row_of_somebody_else(everything, other_api):
    """Every address with an id in it, as a user who knows the id but doesn't own the row."""
    tried = 0
    for method, path in endpoints():
        names = set(re.findall(r"{(\w+)}", path)) - {"scheme_code", "symbol", "isin"}
        if not names or path.startswith("/stocks/transactions"):
            continue
        params = {"part": "ASK", "is_in": False}
        response = other_api.request(method, path_with(path, everything), params=params)
        # 422 says that a field is missing, before anything was looked up
        assert response.status_code in (404, 422), f"{method} {path}: {response.status_code}"
        tried += 1
    assert tried > 40


def test_somebody_elses_rows_can_not_be_changed_or_named(api, other_api, everything, add_account):
    theirs = add_account("Theirs", client=other_api)["id"]
    mine = everything
    entry = {"kind": "EXPENSE", "account_id": theirs, "amount": "5", "entry_date": "2024-01-31"}
    fund = {"scheme_code": 100, "txn_type": "BUY", "txn_date": "2024-01-10", "amount": "1"}
    owed = {"owed": "1", "on": "2024-01-31"}
    calls = [
        ("PUT", f"/entries/{mine['entry_id']['entries']}", entry),
        ("POST", "/entries", {**entry, "category_id": mine["category_id"]}),
        ("POST", "/entries", {**entry, "kind": "TRANSFER", "to_account_id": mine["account_id"]}),
        ("POST", "/transactions", {**fund, "account_id": mine["account_id"]}),
        ("PUT", f"/transactions/{mine['transaction_id']}", fund),
        ("PATCH", f"/sips/{mine['sip_id']}", {"status": "PAUSED"}),
        ("PATCH", f"/sips/{mine['sip_id']}/installments", {"ids": [mine["installment_id"]], "skipped": True}),
        ("PATCH", f"/sips/{mine['sip_id']}/installments/{mine['installment_id']}", {"skipped": True}),
        ("PUT", f"/loans/{mine['loan_id']}/owed", owed),
        ("PATCH", f"/categories/{mine['category_id']}", {"name": "Mine now"}),
        ("POST", "/categories", {"name": "Inside yours", "parent_id": mine["category_id"]}),
        ("POST", "/rules", {"match": "KEYWORD", "text": "tea", "category_id": mine["category_id"]}),
        ("POST", f"/statements/{mine['statement_id']}/save", {}),
    ]
    for method, path, body in calls:
        assert other_api.request(method, path, json=body).status_code == 404, f"{method} {path}"


# ---------- Rows and tables ----------


def test_every_table_that_is_shown_has_a_public_id():
    tables = {mapper.class_.__tablename__ for mapper in Base.registry.mappers if issubclass(mapper.class_, HasPublicId)}
    assert {"accounts", "users", "transactions", "sip_installments", "statement_lines"} <= tables


def test_a_row_added_by_hand_gets_one_as_well(db, user, make_fund):
    make_fund()
    db.execute(
        text("""INSERT INTO transactions (user_id, scheme_code, txn_type, txn_date, amount, nav, units)
                VALUES (:user, 100, 'BUY', '2024-01-05', 10, 10, 1)"""),
        {"user": user.id},
    )
    assert PUBLIC.fullmatch(db.scalar(select(Transactions.public_id)))


def test_a_client_without_a_login_learns_nothing(everything):
    guest = TestClient(app)
    for path in (f"/accounts/{everything['account_id']}", f"/sips/{everything['sip_id']}"):
        response = guest.get(path)
        assert (response.status_code, response.json()) == (401, {"detail": "Not authenticated"})


def test_a_token_works_only_for_its_own_user(make_user, everything):
    stranger = TestClient(app, headers=auth_headers(make_user("ravi@example.com", username="ravi")))
    assert stranger.get("/accounts").json() == []
    assert stranger.get("/entries").json()["total"] == 0
