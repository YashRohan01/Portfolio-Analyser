"""Accounts that were added with only a name: their balance follows statements and transactions."""

import re

import pytest
from sqlalchemy import update

from app.calculations.banks import BANKS, find_bank
from app.models import StatementImports
from tests import statement_files as files
from tests.conftest import BACKEND
from tests.helpers import D


@pytest.fixture
def add_named(api):
    """Adds an account the short way: a name and nothing else."""

    def add(name="Regalia", kind="CREDIT_CARD", **fields) -> dict:
        response = api.post("/accounts", json={"type": kind, "name": name, **fields})
        assert response.status_code == 201, response.text
        return response.json()

    return add


@pytest.fixture
def import_file(api, db):
    """Imports and saves a statement. `closing` is what it prints as the balance, less than zero when it is owed."""

    def give(account, content, closing=None, **details) -> dict:
        response = api.post(
            "/statements", data={"account_id": account["id"]}, files={"file": ("statement", content, "text/csv")}
        )
        assert response.status_code == 201, response.text
        statement = response.json()
        if closing is not None:
            db.execute(
                update(StatementImports)
                .where(StatementImports.public_id == statement["id"])
                .values(closing_balance=D(closing))
            )
            db.commit()
        saved = api.post(f"/statements/{statement['id']}/save", json=details)
        assert saved.status_code == 200, saved.text
        return saved.json()

    return give


def csv(*lines: tuple[str, str, str]) -> bytes:
    """Lines of a card: date, text and what was spent."""
    return ("Date,Description,Amount\n" + "".join(f"{day},{text},{amount}\n" for day, text, amount in lines)).encode()


DECEMBER = csv(("05/12/2023", "TEA STALL", "300.00"), ("20/12/2023", "BOOKS", "700.00"))
JANUARY = csv(("04/01/2024", "FUEL", "500.00"), ("18/01/2024", "SHOES", "1500.00"))


def now(api, account) -> dict:
    return api.get(f"/accounts/{account['id']}").json()


def balance(api, account) -> str:
    return now(api, account)["balance"]


def correct(api, account, amount) -> None:
    assert api.post(f"/accounts/{account['id']}/correction", json={"balance": amount}).status_code == 200


# ---------- Adding ----------


@pytest.mark.parametrize("kind", ["CREDIT_CARD", "SAVINGS", "SALARY", "CURRENT", "WALLET", "CASH"])
def test_a_name_is_enough(add_named, kind):
    account = add_named(kind=kind)
    assert (account["balance"], account["opening_balance"], account["opened_on"]) == ("0.00", None, None)


def test_a_balance_without_a_date_is_from_today(add_named):
    card = add_named(opening_balance="2500")
    assert (card["balance"], card["opened_on"]) == ("-2500.00", "2024-01-31")


# ---------- Typed transactions ----------


def test_every_typed_transaction_counts_whatever_its_date(api, add_named, add_entry):
    card = add_named()
    add_entry(card, "400", entry_date="2021-03-01")
    add_entry(card, "100")
    assert balance(api, card) == "-500.00"
    points = api.get(f"/accounts/{card['id']}/history").json()
    assert (points[0]["date"], points[-1]["balance"]) == ("2021-03-01", -500)


def test_what_is_spent_on_the_card_is_part_of_what_the_user_owes(api, add_named, add_account, add_entry):
    add_account()
    card = add_named()
    add_entry(card, "400")
    wealth = api.get("/wealth").json()
    assert (wealth["cards"], wealth["total"]) == ("400.00", "9600.00")
    assert api.get("/wealth/timeline").json()[-1]["owed"] == 400
    assert api.get("/accounts/trend").json()["now"] == "9600.00"


def test_no_warning_that_an_old_transaction_does_not_count(api, add_named):
    draft = {"kind": "EXPENSE", "account_id": add_named()["id"], "amount": "5", "entry_date": "2020-01-01"}
    assert api.post("/entries/check", json=draft).json() == []


# ---------- Statements ----------


def test_a_statement_from_before_the_card_was_added_counts(api, add_named, import_file):
    card = add_named()
    import_file(card, DECEMBER)
    assert balance(api, card) == "-1000.00"


@pytest.mark.parametrize("order", [(0, 1), (1, 0)])
def test_the_newest_statement_sets_the_balance_in_any_order(api, add_named, add_entry, import_file, order):
    """The card owed 2,000 before December, which no statement here has."""
    card, both = add_named(), [(DECEMBER, "-3000"), (JANUARY, "-5000")]
    for number in order:
        import_file(card, *both[number])
    assert balance(api, card) == "-5000.00"
    add_entry(card, "250", entry_date="2024-01-25")
    assert balance(api, card) == "-5250.00"
    page = api.get(f"/accounts/{card['id']}/statement").json()["items"]
    assert [line["balance"] for line in page] == ["-5250.00", "-5000.00", "-3500.00", "-3000.00", "-2300.00"]


def test_a_payment_typed_as_well_does_not_count_twice(api, add_named, add_entry, import_file):
    card = add_named()
    add_entry(card, "499", entry_date="2024-01-03", payee="Fuel as I remember it")
    import_file(card, JANUARY, "-2000")
    assert balance(api, card) == "-2000.00"


def test_undoing_a_statement_goes_back(api, add_named, add_entry, import_file):
    card = add_named()
    add_entry(card, "100")
    import_file(card, DECEMBER, "-3000")
    newest = import_file(card, JANUARY, "-5000")
    assert balance(api, card) == "-5100.00"
    assert api.delete(f"/statements/{newest['id']}").status_code == 204
    assert balance(api, card) == "-3100.00"


def test_a_bank_statement_gives_the_balance_without_a_question(api, add_named, import_file):
    bank = add_named("HDFC", "SAVINGS")
    saved = import_file(bank, files.hdfc())
    assert (saved["can_start_here"], saved["account_starts"]) == (False, None)
    assert balance(api, bank) == "167200.00"
    text = api.get(f"/accounts/{bank['id']}/statement/file").text
    assert text.strip().endswith("167200.00")


# ---------- Corrections ----------


def test_what_the_user_said_today_wins_over_an_older_statement(api, add_named, import_file):
    card = add_named()
    correct(api, card, "10000")
    statement = import_file(card, JANUARY, "-8000")
    assert balance(api, card) == "-10000.00"
    api.delete(f"/statements/{statement['id']}")
    assert balance(api, card) == "-10000.00"


def test_an_older_statement_without_a_balance_leaves_what_the_user_said(api, add_named, import_file):
    card = add_named()
    correct(api, card, "10000")
    import_file(card, DECEMBER)
    assert balance(api, card) == "-10000.00"


def test_a_correction_that_the_statement_makes_needless_goes(api, add_named, import_file):
    card = add_named()
    correct(api, card, "8000")
    import_file(card, JANUARY, "-8000")
    assert balance(api, card) == "-8000.00"
    kinds = [line["entry"]["kind"] for line in api.get(f"/accounts/{card['id']}/statement").json()["items"]]
    assert kinds == ["EXPENSE", "EXPENSE"]


# ---------- Changing an account that is there ----------


def test_emptying_the_amount_lets_older_statements_count(api, add_named, import_file):
    card = add_named(opening_balance="0")
    import_file(card, JANUARY, "-5000")
    assert balance(api, card) == "0.00"  # it starts today, after all of them
    empty = {"type": "CREDIT_CARD", "name": "Regalia", "opening_balance": None, "opened_on": None}
    assert api.put(f"/accounts/{card['id']}", json=empty).json()["balance"] == "-5000.00"


def test_emptying_the_amount_takes_the_filled_gap_away(api, db, add_named, import_file):
    """It started with the statement of an older month before, and a correction kept today's balance."""
    bank = add_named("HDFC", "SAVINGS", opening_balance="1000", opened_on="2024-01-20")
    import_file(bank, files.hdfc(), start_here=True)
    assert balance(api, bank) == "1000.00"
    empty = {"type": "SAVINGS", "name": "HDFC"}
    assert api.put(f"/accounts/{bank['id']}", json=empty).json()["balance"] == "167200.00"
    [statement] = api.get("/statements").json()["items"]
    assert not statement["starts_here"]
    assert api.delete(f"/statements/{statement['id']}").status_code == 204
    assert balance(api, bank) == "0.00"


def test_an_amount_can_be_given_later(api, add_named, add_entry):
    card = add_named()
    add_entry(card, "400", entry_date="2024-01-10")
    details = {"type": "CREDIT_CARD", "name": "Regalia", "opening_balance": "50", "opened_on": "2024-01-20"}
    assert api.put(f"/accounts/{card['id']}", json=details).json()["balance"] == "-50.00"


# ---------- Banks ----------


@pytest.mark.parametrize(
    ("text", "bank"),
    [
        ("HDFC BANK LIMITED", "HDFC Bank"),
        ("SBI Card", "State Bank of India"),
        ("Union Bank of India", "Union Bank of India"),
        ("Central Bank of India", "Central Bank of India"),
        ("BANK OF INDIA", "Bank of India"),
        ("South Indian Bank", "South Indian Bank"),
        ("Amex", "American Express"),
        ("Payment to ICICI from Axis", "ICICI Bank"),
        ("Corner shop", None),
    ],
)
def test_the_bank_a_text_names(text, bank):
    assert find_bank(text) == bank


def test_each_bank_is_found_by_its_own_name():
    assert [find_bank(bank.name) for bank in BANKS] == [bank.name for bank in BANKS]


def test_the_drop_down_has_the_same_banks():
    source = BACKEND.parent / "frontend/src/lib/banks.ts"
    if not source.exists():
        pytest.skip("The frontend isn't beside the backend here")
    assert set(re.findall(r'^  "(.+)",$', source.read_text(), re.M)) == {bank.name for bank in BANKS}


# ---------- The statement is the truth ----------


def on_days(api, account, *days):
    points = [api.get(f"/accounts/{account['id']}/history", params={"since": d, "until": d}).json() for d in days]
    return [point[-1]["balance"] for point in points]


@pytest.mark.parametrize("order", [(0, 1), (1, 0)])
@pytest.mark.parametrize("opened_on", [None, "2023-12-01"])
def test_every_statement_ends_at_its_own_balance(api, add_named, import_file, order, opened_on):
    """A month between them is missing, and nothing of it is known."""
    start = {"opening_balance": "40", "opened_on": opened_on} if opened_on else {}
    card, both = add_named(**start), [(DECEMBER, "-3000"), (JANUARY, "-9000")]
    for number in order:
        import_file(card, *both[number])
    assert on_days(api, card, "2023-12-20", "2024-01-17", "2024-01-18") == [-3000, -3500, -9000]
    lines = api.get(f"/accounts/{card['id']}/statement").json()["items"]
    assert [line["balance"] for line in lines][:3] == ["-9000.00", "-3500.00", "-3000.00"]
    assert balance(api, card) == "-9000.00"
    assert api.get(f"/accounts/{card['id']}/statement/file").text.strip().endswith("-9000.00")


def test_a_purchase_of_the_last_day_that_the_next_bill_has(api, add_named, import_file):
    card = add_named()
    import_file(card, DECEMBER, "-3000")
    import_file(card, csv(("20/12/2023", "COACH", "800.00"), ("04/01/2024", "FUEL", "500.00")), "-4300")
    assert on_days(api, card, "2023-12-20", "2023-12-21", "2024-01-04") == [-3000, -3800, -4300]


def test_what_the_user_said_later_stays_when_an_older_statement_comes(api, add_named, import_file):
    bank = add_named("HDFC", "SAVINGS", opening_balance="1000", opened_on="2023-12-01")
    correct(api, bank, "7000")
    import_file(bank, b"Date,Narration,Debit,Credit,Balance\n05/12/23,SALARY,,300,2500\n")
    assert (on_days(api, bank, "2023-12-05"), balance(api, bank)) == ([2500], "7000.00")
