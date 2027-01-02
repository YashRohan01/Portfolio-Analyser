"""Importing bank and card statements: opening the file, sorting its lines, saving and undoing."""

from datetime import date
from decimal import Decimal

import pytest
from sqlalchemy import select

from app.calculations.narrations import is_card_bill, is_repayment, mentions, names_account, read_narration
from app.calculations.payees import plain
from app.calculations.statement_table import find_columns, money, read_grid, split_date
from app.core.errors import InvalidRequest, PasswordNeeded
from app.services import statement_reader
from tests import statement_files as files
from tests.helpers import D, rows

# ---------- Reading ----------


@pytest.mark.parametrize(
    ("text", "day", "rest"),
    [
        ("01/02/24", date(2024, 2, 1), ""),
        ("1 Feb 2024", date(2024, 2, 1), ""),
        ("01-FEB-24 SWIGGY", date(2024, 2, 1), "SWIGGY"),
        ("2024-02-01", date(2024, 2, 1), ""),
        ("Feb 1, 2024", date(2024, 2, 1), ""),
        ("01.02.2024 21:10:05", date(2024, 2, 1), ""),
        ("01/02/\n2024", date(2024, 2, 1), ""),
    ],
)
def test_dates_are_read_day_first(text, day, rest):
    assert split_date(text) == (day, rest)


@pytest.mark.parametrize("text", ["", "31/02/2024", "12/25/2024", "Total", "400112345678"])
def test_other_texts_are_not_dates(text):
    assert split_date(text) is None


@pytest.mark.parametrize(
    ("text", "value", "side"),
    [
        ("1,25,000.50", "125000.50", None),
        ("₹ 450", "450", None),
        ("9,000.00 Cr", "9000.00", "CR"),
        ("12.00Dr", "12.00", "DR"),
        ("(300.00)", "-300.00", None),
        ("- 40.00", "-40.00", None),
    ],
)
def test_amounts(text, value, side):
    found = money(text)
    assert (found.value, found.side) == (D(value), side)


def test_what_is_not_an_amount():
    assert money("-") is None and money("") is None and money("UPI 45") is None


@pytest.mark.parametrize(
    "headings",
    [
        ["Date", "Narration", "Chq./Ref.No.", "Value Dt", "Withdrawal Amt.", "Deposit Amt.", "Closing Balance"],
        ["Txn Date", "Value Date", "Description", "Ref No./Cheque No.", "Debit", "Credit", "Balance"],
        ["S No.", "Value Date", "Transaction Date", "Transaction Remarks", "Withdrawal Amount (INR )",
         "Deposit Amount (INR )", "Balance (INR )"],
        ["Tran Date", "Chq No", "Particulars", "Debit", "Credit", "Balance", "Init. Br"],
        ["Sl. No.", "Transaction Date", "Description", "Chq / Ref No.", "Amount", "Dr / Cr", "Balance", "Dr / Cr"],
        ["Date", "SerNo.", "Transaction Details", "Reward Points", "Intl.# amount", "Amount (in₹)"],
    ],
)  # fmt: skip
def test_headings_of_the_large_banks(headings):
    columns = find_columns(headings)
    assert headings[columns.date] not in ("Value Date", "Value Dt")
    assert columns.amount is not None or (columns.debit is not None and columns.credit is not None)


def test_other_rows_are_not_headings():
    assert find_columns(["Total Dues", "Minimum Amount Due", "Payment Due Date"]) is None
    assert find_columns(["01/01/24", "UPI-SWIGGY", "450.00", "", "49,550.00"]) is None


def shape(content, password=None, is_card=False):
    table = statement_reader.read(content, password, is_card).table
    assert not table.breaks and not table.unread
    return [(row.on.isoformat(), str(row.amount)) for row in table.rows]


def test_pdf_without_lines_over_two_pages():
    table = statement_reader.read(files.hdfc(), None, False).table
    assert [(row.on.day, row.amount) for row in table.rows] == [
        (1, D("-450")), (2, D("125000")), (3, D("-5000")), (5, D("-350")), (8, D("-2000"))
    ]  # fmt: skip
    assert (table.opening, table.closing) == (50000, 167200)
    assert table.rows[0].text.endswith("PAYMENT FROM PHONE")
    assert "HDFC BANK LIMITED" not in table.rows[2].text  # the foot of the page
    assert "SUMMARY" not in table.rows[-1].text


def test_pdf_with_lines_and_the_newest_first():
    assert shape(files.ruled()) == [("2024-01-04", "-1000.00"), ("2024-01-07", "9500.00"), ("2024-01-09", "-620.00")]


def test_pdf_with_the_date_in_the_middle_of_a_description():
    table = statement_reader.read(files.centred(), None, False).table
    assert [row.text for row in table.rows] == [
        "UPI/P2M/400212345678/ BLINKIT/groceries /AXIS BANK",
        "UPI/P2A/400312345678/ MEERA NAIR/lunch /HDFC BANK",
        "NEFT/N004/ACME PAYROLL SERVICES /ICICI BANK",
    ]


def test_a_description_that_runs_into_the_next_column_keeps_the_payee():
    pdf = files.Printed()
    pdf.row(
        ("Date", 45, "c"),
        ("Narration", 150, "c"),
        ("Chq./Ref.No.", 300, "c"),
        ("Withdrawal", 420, "c"),
        ("Deposit", 490, "c"),
        ("Balance", 550, "c"),
    )
    text, number = "NEFT DR-HDFC0000240-KIRAN ESTATES-NETBANK", "N27012345678"
    pdf.row(("05/01/24", 30), (text, 65), (number, 262), ("100.00", 445, "r"), ("900.00", 575, "r"))
    row = statement_reader.read(pdf.done(), None, False).table.rows[0]
    assert read_narration(row.text).payee == "Kiran Estates"


def test_credit_card_pdf():
    table = statement_reader.read(files.card(), None, True).table
    assert [row.amount for row in table.rows] == [D("-412"), D("-649"), D("9000"), D("1299")]
    assert table.rows[0].text == "SWIGGY BANGALORE IN"  # without the reward points
    assert table.opening is None


def test_csv_and_excel():
    assert shape(files.HDFC_CSV.encode()) == [("2024-01-01", "-300.00"), ("2024-01-02", "81.00")]
    assert shape(files.workbook()) == [("2024-01-03", "-240.00"), ("2024-01-04", "-260.50")]
    assert shape("Date\tParticulars\tAmount\tDr/Cr\n01/01/24\tTEA\t20.00\tDR\n".encode("utf-16")) == [
        ("2024-01-01", "-20.00")
    ]


@pytest.mark.parametrize("make", [files.hdfc, files.ruled, files.workbook])
def test_locked_files_need_their_password(make):
    content = make("Asha1990")
    with pytest.raises(PasswordNeeded, match="is protected"):
        statement_reader.read(content, None, False)
    with pytest.raises(PasswordNeeded, match="doesn't open"):
        statement_reader.read(content, "asha1990", False)
    assert statement_reader.read(content, "Asha1990", False).table.rows


@pytest.mark.parametrize(
    ("content", "says"),
    [
        (b"", "empty"),
        (b"hello, world", "no list of transactions"),
        (b"%PDF-1.4 cut off", "can't be opened"),
        (b"PK\x03\x04 cut off", "can't be opened"),
        (b"\xd0\xcf\x11\xe0 cut off", "can't be opened"),
        (files.scanned(), "scanned picture"),
    ],
)
def test_files_that_cannot_be_read_say_why(content, says):
    with pytest.raises(InvalidRequest, match=says):
        statement_reader.read(content, None, False)


def test_too_large_a_file(monkeypatch):
    monkeypatch.setattr(statement_reader, "LARGEST", 10)
    with pytest.raises(InvalidRequest, match="larger than"):
        statement_reader.read(b"x" * 11, None, False)


HEAD = ["Date", "Description", "Debit", "Credit", "Balance"]


def test_a_missing_line_shows_in_the_running_balance():
    table = read_grid([HEAD, ["01/01/24", "A", "10", "", "90"], ["02/01/24", "B", "10", "", "70"]], False)
    assert (len(table.rows), table.breaks) == (2, 1)


def test_balances_that_are_printed_once_a_day():
    grid = [HEAD, ["01/01/24", "A", "10", "", ""], ["01/01/24", "B", "5", "", "85"], ["02/01/24", "C", "", "1", "86"]]
    table = read_grid(grid, False)
    assert (table.breaks, table.opening, table.closing) == (0, 100, 86)


def test_lines_of_one_day_are_put_in_the_order_of_the_balance():
    grid = [HEAD, ["01/01/24", "SECOND", "5", "", "85"], ["01/01/24", "FIRST", "10", "", "90"]]
    assert [row.text for row in read_grid(grid, False).rows] == ["FIRST", "SECOND"]


def test_one_amount_column_takes_its_direction_from_the_balance():
    grid = [["Date", "Details", "Amount", "Balance"], ["01/01/24", "Opening balance", "", "100"],
            ["01/01/24", "A", "10", "90"], ["02/01/24", "B", "30", "120"]]  # fmt: skip
    table = read_grid(grid, False)
    assert ([row.amount for row in table.rows], table.unread) == ([-10, 30], 0)


def test_a_direction_that_nothing_tells_is_not_made_up():
    table = read_grid([["Date", "Details", "Amount"], ["01/01/24", "A", "10"]], False)
    assert (table.rows, table.unread) == ([], 1)


# ---------- Who was paid ----------

KNOWN = {"swiggy": "Swiggy", "netflix": "Netflix"}


@pytest.mark.parametrize(
    ("text", "payee", "note"),
    [
        ("UPI-RAHUL SHARMA-RAHUL.S@OKAXIS- UTIB0000001-400812345678-TRIP", "Rahul Sharma", "TRIP"),
        ("UPI-BUNDL TECHNOLOGIES-SWIGGY@AXB-UTIB0000100-400112345678-UPI", "Swiggy", ""),
        ("TO TRANSFER-UPI/DR/400912345678/MEERA/YESB/meera@ybl/UPI--", "Meera", ""),
        ("UPI/P2A/400312345678/ MEERA NAIR/lunch /HDFC BANK", "Meera Nair", "lunch"),
        ("NEFT CR-CITI0000001-INFOSYS LIMITED-ASHA RAO-CITIN24012345", "Infosys", "ASHA RAO"),
        ("IMPS-400812345678-VIKRAM RAO-HDFC-XXXXXXXX1234-LOAN BACK", "Vikram Rao", "LOAN BACK"),
        ("POS 416021XXXXXX1234 SRI KRISHNA CAFE POS DEBIT", "Sri Krishna Cafe", ""),
        ("PAYU*NETFLIX MUMBAI", "Netflix", ""),
        ("RAZORPAY*THIRD WAVE COFFEE BANGALORE IN", "Third Wave Coffee", ""),
        ("ACH D- BAJAJ FINANCE LTD-123456", "Bajaj Finance", ""),
        ("ATW-416021XXXXXX1234-S1ANBG12-BANGALORE", "ATM", ""),
        ("INTEREST PAID TILL 31-DEC-2023", "Interest", ""),
        ("SMS CHRG Q3", "Bank charges", ""),
        ("UPI-9876543210@YBL-433212345678", "9876543210", ""),
        ("UPI/433212345678/Paid via CRED/RAVI/YES BANK", "Ravi", ""),
    ],
)
def test_the_payee_is_found_in_what_the_bank_writes(text, payee, note):
    found = read_narration(text, KNOWN)
    assert (found.payee, found.note) == (payee, note)


def test_own_accounts_and_card_bills():
    assert names_account("IMPS-4001-ASHA-HDFC-XXXXXX1234-SELF", "1234", [])
    assert not names_account("UPI/400112341234/MEERA", "1234", [])
    assert names_account("UPI/4001/ASHA/asha@okicici", None, ["asha@okicici"])
    assert not names_account("UPI/4001/ASHA/natasha@okicici", None, ["asha@okicici"])
    assert is_card_bill("BIL/ONL/0001/CREDIT CARD PAYMENT") and not is_card_bill("UPI/1/Paid via CRED/RAVI")
    assert is_repayment("BBPS PAYMENT RECEIVED") and not is_repayment("PAYMENT REVERSAL MYNTRA")
    assert mentions("Card No: 4160 21XX XXXX 9876", "9876") and not mentions("Total 9876", "9876")


# ---------- Through the API ----------


@pytest.fixture
def give(api):
    def send(account, content, password=None, name="statement.pdf", client=api):
        data = {"account_id": account["id"], **({"password": password} if password else {})}
        return client.post("/statements", data=data, files={"file": (name, content)})

    return send


@pytest.fixture
def read(give):
    def send(*args, **kwargs):
        response = give(*args, **kwargs)
        assert response.status_code == 201, response.text
        return response.json()

    return send


def part(api, statement, name):
    return {row["key"]: row for row in rows(api, f"/statements/{statement['id']}/groups", part=name)}


def choose(api, statement, group, part="ASK", **choice):
    body = {"part": part, "key": group["key"], "is_in": group["is_in"], **choice}
    return api.patch(f"/statements/{statement['id']}/lines", json=body)


def save(api, statement, **details):
    response = api.post(f"/statements/{statement['id']}/save", json=details)
    assert response.status_code == 200, response.text
    return response.json()


def balance(api, account):
    return api.get(f"/accounts/{account['id']}").json()["balance"]


def category(api, key):
    return next(item["id"] for item in api.get("/categories").json() if item["key"] == key)


def test_the_app_asks_for_the_password_and_keeps_nothing_until_then(api, add_account, give):
    account = add_account()
    locked = files.hdfc("Asha1990")
    asked, wrong = give(account, locked), give(account, locked, "guess")
    assert (asked.status_code, wrong.status_code) == (423, 423)
    assert "is protected" in asked.json()["detail"] and "doesn't open" in wrong.json()["detail"]
    assert api.get("/statements").json()["total"] == 0
    assert give(account, locked, "Asha1990").status_code == 201


def test_the_password_is_never_answered_or_stored(db, add_account, read):
    statement = read(add_account(), files.hdfc("Asha1990"), "Asha1990")
    from app.models import StatementImports

    stored = db.scalar(select(StatementImports).where(StatementImports.public_id == statement["id"]))
    assert "Asha1990" not in str(statement) + str(vars(stored))


def test_lines_are_grouped_by_payee_and_only_unknown_ones_are_asked(api, add_account, read):
    account = add_account(balance="50000", last4="1234")
    statement = read(account, files.hdfc())
    assert statement["names_account"] is True
    assert (statement["lines"], statement["asks"], statement["breaks"]) == (5, 2, 0)
    assert (statement["money_in"], statement["money_out"]) == ("125000.00", "7800.00")
    assert set(part(api, statement, "ASK")) == {"infosys", "rahul sharma"}
    known = part(api, statement, "SORTED")
    assert (known["swiggy"]["count"], known["swiggy"]["total"]) == (2, "800.00")
    assert known["swiggy"]["category_id"] is not None
    assert balance(api, account) == "50000.00"  # nothing counts before it is saved


def test_an_answer_covers_the_group_and_is_remembered(api, add_account, read):
    statement = read(add_account(balance="50000"), files.hdfc())
    salary = category(api, "SALARY")
    group = part(api, statement, "ASK")["infosys"]
    assert choose(api, statement, group, kind="INCOME", category_id=salary, remember=True).json() == {"changed": 1}
    assert part(api, statement, "SORTED")["infosys"]["reason"] == "CHOSEN"
    assert (
        api.get("/categories/suggestion", params={"payee": "Infosys", "kind": "INCOME"}).json()["category_id"] == salary
    )


def test_a_cab_is_transport_until_the_user_says_party(api, add_account, read):
    statement = read(add_account(balance="5000"), files.workbook())
    group = part(api, statement, "SORTED")["uber"]
    assert group["category_id"] == category(api, "CABS")
    party = category(api, "PARTY_CABS")
    where = {"part": "SORTED", "key": group["key"], "is_in": False}
    api.patch(f"/statements/{statement['id']}/lines", json={**where, "kind": "EXPENSE", "category_id": party})
    assert part(api, statement, "SORTED")["uber"]["category_id"] == party


def test_single_lines_can_differ_from_their_group(api, add_account, read):
    statement = read(add_account(balance="50000"), files.hdfc())
    group = part(api, statement, "SORTED")["swiggy"]
    where = {"part": "SORTED", "key": "swiggy", "is_in": False}
    lines = api.get(f"/statements/{statement['id']}/lines", params=where).json()["items"]
    gift = category(api, "GIFTS")
    choose(api, statement, group, "SORTED", line_ids=[lines[0]["id"]], kind="EXPENSE", category_id=gift)
    assert part(api, statement, "SORTED")["swiggy"]["is_mixed"] is True


def test_a_note_goes_with_the_transactions(api, add_account, read):
    statement = read(add_account(balance="50000"), files.hdfc())
    food = category(api, "EATING_OUT")
    group = part(api, statement, "ASK")["rahul sharma"]
    choose(api, statement, group, kind="EXPENSE", category_id=food, note=" Dinner in Goa ")
    assert part(api, statement, "SORTED")["rahul sharma"]["note"] == "Dinner in Goa"
    group = part(api, statement, "SORTED")["rahul sharma"]
    choose(api, statement, group, "SORTED", kind="EXPENSE", category_id=food)  # says nothing about the note
    save(api, statement)
    notes = {item["payee"]: item["note"] for item in rows(api, "/entries")}
    assert (notes["Rahul Sharma"], notes["Swiggy"]) == ("Dinner in Goa", None)


def test_a_note_is_offered_again_while_sorting(api, other_api, add_account, read):
    statement = read(add_account(balance="50000"), files.hdfc())
    group = part(api, statement, "ASK")["rahul sharma"]
    choose(api, statement, group, kind="EXPENSE", category_id=category(api, "EATING_OUT"), note="Dinner in Goa")
    assert api.get("/entries/notes?q=goa").json() == [{"note": "Dinner in Goa"}]
    save(api, statement)
    assert api.get("/entries/notes?q=goa").json() == [{"note": "Dinner in Goa"}]
    assert other_api.get("/entries/notes?q=goa").json() == []


def test_single_lines_can_have_their_own_note_and_lose_it(api, add_account, read):
    statement = read(add_account(balance="50000"), files.hdfc())
    group = part(api, statement, "SORTED")["swiggy"]
    where = {"part": "SORTED", "key": "swiggy", "is_in": False}
    line = api.get(f"/statements/{statement['id']}/lines", params=where).json()["items"][0]
    same = {"kind": "EXPENSE", "category_id": group["category_id"]}
    choose(api, statement, group, "SORTED", line_ids=[line["id"]], note="With friends", **same)
    now = part(api, statement, "SORTED")["swiggy"]
    assert (now["note"], now["notes_differ"], now["is_mixed"]) == (None, True, False)
    choose(api, statement, group, "SORTED", note="", **same)
    now = part(api, statement, "SORTED")["swiggy"]
    assert (now["note"], now["notes_differ"]) == (None, False)


def test_saving_adds_everything_and_unanswered_lines_have_no_category(api, add_account, read):
    account = add_account(balance="50000")
    saved = save(api, read(account, files.hdfc()))
    assert (saved["status"], saved["closing_balance"]) == ("SAVED", "167200.00")
    entries = rows(api, "/entries")
    assert len(entries) == 5 and {item["source"] for item in entries} == {"STATEMENT"}
    assert {item["payee"] for item in entries if item["category_id"] is None} == {"Infosys", "Rahul Sharma"}
    again = api.post(f"/statements/{saved['id']}/save", json={})
    assert again.status_code == 409


def test_what_is_in_the_app_already_is_left_out(api, add_account, add_entry, read):
    account = add_account(balance="50000")
    add_entry(account, "450", payee="Dinner", entry_date="2024-01-01")  # another name, the same day
    add_entry(account, "2000", payee="Rahul", entry_date="2024-01-08", entry_time="21:15")  # the time doesn't matter
    add_entry(account, "350", payee="Swiggy", entry_date="2024-01-04")  # the same shop and amount, another day
    statement = read(account, files.hdfc())
    assert statement["counts"]["KNOWN"] == 2
    assert part(api, statement, "KNOWN")["rahul sharma"]["same_as"] == "Rahul, 08 Jan 2024"
    save(api, statement)
    assert len(rows(api, "/entries")) == 3 + 3


def test_a_line_that_only_looks_the_same_can_be_added_anyway(api, add_account, add_entry, read):
    account = add_account(balance="50000")
    add_entry(account, "450", payee="Dinner", entry_date="2024-01-01")
    statement = read(account, files.hdfc())
    choose(api, statement, part(api, statement, "KNOWN")["swiggy"], "KNOWN", is_left_out=False)
    save(api, statement)
    assert len(rows(api, "/entries")) == 1 + 5


def test_the_same_statement_twice_adds_nothing(api, add_account, read):
    account = add_account(balance="50000")
    save(api, read(account, files.hdfc()))
    second = read(account, files.hdfc())
    assert second["counts"] == {"ASK": 0, "SORTED": 0, "KNOWN": 0, "IMPORTED": 5, "LEFT_OUT": 0}
    assert second["duplicates"] == 0  # there is nothing to choose
    save(api, second)
    assert (len(rows(api, "/entries")), balance(api, account)) == (5, "167200.00")


def test_two_reviews_of_one_statement_add_it_once(api, add_account, read):
    account = add_account(balance="50000")
    first, second = read(account, files.hdfc()), read(account, files.hdfc())
    save(api, first)
    assert save(api, second)["counts"]["IMPORTED"] == 5
    assert len(rows(api, "/entries")) == 5


def test_two_equal_payments_on_one_day_stay_two(api, add_account, add_entry, read):
    account = add_account()
    add_entry(account, "20", payee="Tea", entry_date="2024-01-05")
    text = "Date,Narration,Debit,Credit\n05/01/24,UPI/1/TEA/x,20,\n05/01/24,UPI/2/TEA/x,20,\n"
    statement = read(account, text.encode())
    assert (statement["counts"]["KNOWN"], statement["lines"]) == (1, 2)


TEAS = "Date,Narration,Debit,Credit\n05/01/24,UPI/1/LUNCH/x,20,\n05/01/24,UPI/2/TEA/x,20,\n06/01/24,UPI/3/TEA/x,20,\n"


def duplicates(api, statement):
    return rows(api, f"/statements/{statement['id']}/duplicates")


def keep(api, statement, **details):
    return api.patch(f"/statements/{statement['id']}/duplicates", json=details)


def test_duplicates_are_shown_next_to_what_is_recorded(api, add_account, add_entry, read):
    account = add_account()
    add_entry(account, "20", payee="Tea", entry_date="2024-01-05")
    statement = read(account, TEAS.encode())
    [found] = duplicates(api, statement)  # not the tea of the next day
    assert (found["line_date"], found["amount"], found["recorded"]) == ("2024-01-05", "-20.00", ["Tea"])
    assert [line["payee"] for line in found["lines"]] == ["Lunch", "Tea"]
    # The bank has two, so one of them is new: the one with another name
    assert (statement["duplicates"], statement["counts"]["KNOWN"], found["keep"]) == (1, 1, "STATEMENT")
    assert list(part(api, statement, "KNOWN")) == ["tea"]


@pytest.mark.parametrize(("way", "total"), [("RECORDED", 1), ("STATEMENT", 2), ("ALL", 3)])
def test_the_user_says_how_many_of_the_same_transactions_stay(api, add_account, add_entry, read, way, total):
    account = add_account()
    add_entry(account, "20", payee="Tea", entry_date="2024-01-05")
    statement = read(account, TEAS.encode())
    choice = {"line_date": "2024-01-05", "amount": "-20", "keep": way}
    assert keep(api, statement, choices=[choice]).json() == {"left_out": 3 - total}
    assert duplicates(api, statement)[0]["keep"] == way
    save(api, statement)  # looks for duplicates again, and leaves the answer alone
    days = [item["entry_date"] for item in rows(api, "/entries")]
    assert (days.count("2024-01-05"), days.count("2024-01-06")) == (total, 1)


def test_one_answer_can_cover_all_duplicates_but_a_few(api, add_account, add_entry, read):
    account = add_account(balance="50000")
    first = read(account, files.hdfc())
    for line in rows(api, f"/statements/{first['id']}/all"):
        kind = "INCOME" if float(line["amount"]) > 0 else "EXPENSE"
        add_entry(account, line["amount"].lstrip("-"), kind=kind, entry_date=line["line_date"])
    second = read(account, files.hdfc())
    assert (second["duplicates"], len(duplicates(api, second))) == (5, 5)
    one = {"line_date": "2024-01-01", "amount": "-450.00", "keep": "RECORDED"}
    assert keep(api, second, everything="ALL", choices=[one]).json() == {"left_out": 1}
    now = api.get(f"/statements/{second['id']}").json()
    assert (now["duplicates"], now["counts"]["KNOWN"]) == (5, 1)  # those that are added stay marked
    save(api, second)
    assert len(rows(api, "/entries")) == 5 + 4


def test_money_in_is_no_duplicate_of_money_out(api, add_account, add_entry, read):
    account = add_account()
    add_entry(account, "20", payee="Tea", entry_date="2024-01-05")
    statement = read(account, b"Date,Narration,Debit,Credit\n05/01/24,TEA REFUND,,20\n")
    assert (statement["duplicates"], duplicates(api, statement)) == (0, [])


def test_a_transaction_typed_during_the_review_is_noticed_when_saving(api, add_account, add_entry, read):
    account = add_account()
    statement = read(account, TEAS.encode())
    assert statement["duplicates"] == 0
    add_entry(account, "20", payee="Tea", entry_date="2024-01-06")
    assert save(api, statement)["duplicates"] == 1
    assert len(rows(api, "/entries")) == 3


def test_duplicates_are_only_chosen_during_the_review(api, add_account, read):
    saved = save(api, read(add_account(), TEAS.encode()))
    assert keep(api, saved, everything="ALL").status_code == 409


NOVEMBER = """Date,Narration,Debit,Credit,Balance
01/11/23,UPI/1/SWIGGY/x,100,,900
10/11/23,UPI/2/TEA/x,20,,880
10/11/23,UPI/3/TEA/x,20,,860
30/11/23,UPI/4/ZEPTO/x,200,,660
"""
LONGER = """Date,Narration,Debit,Credit,Balance
05/10/23,UPI/0/ACME/x,500,,1000
01/11/23,UPI/1/SWIGGY/x,100,,900
10/11/23,UPI/2/TEA/x,20,,880
10/11/23,UPI/3/TEA/x,20,,860
30/11/23,UPI/4/ZEPTO/x,200,,660
30/11/23,UPI/5/ZEPTO/x,200,,460
15/12/23,SALARY,,9000,9460
"""


def spent(api):
    return sorted(
        (item["entry_date"], item["amount"]) for item in rows(api, "/entries") if item["kind"] != "CORRECTION"
    )


ALL_DAYS = [
    ("2023-10-05", "500.00"),
    ("2023-11-01", "100.00"),
    ("2023-11-10", "20.00"),
    ("2023-11-10", "20.00"),
    ("2023-11-30", "200.00"),
    ("2023-11-30", "200.00"),
    ("2023-12-15", "9000.00"),
]


@pytest.mark.parametrize("start_here", [True, False])
def test_statements_that_overlap_count_every_payment_once(api, add_account, read, start_here):
    """The first one was downloaded during its last day, before the second payment of that day."""
    account = add_account(balance="9460", opened_on="2023-12-31")
    save(api, read(account, NOVEMBER.encode()), start_here=start_here)
    longer = read(account, LONGER.encode())
    assert (longer["counts"]["IMPORTED"], longer["duplicates"], duplicates(api, longer)) == (4, 0, [])
    again = part(api, longer, "IMPORTED")["swiggy"]
    assert again["same_as"] == "statement.pdf"
    assert choose(api, longer, again, "IMPORTED", is_left_out=False).status_code == 409
    keep(api, longer, everything="ALL")
    save(api, longer, start_here=start_here)
    assert spent(api) == ALL_DAYS
    assert (balance(api, account), corrections(api)) == ("9460.00", [])
    third = read(account, LONGER.encode())
    assert third["counts"]["IMPORTED"] == 7
    save(api, third)
    assert spent(api) == ALL_DAYS


def test_overlapping_statements_can_come_the_longer_one_first(api, add_account, read):
    account = add_account(balance="50000")
    save(api, read(account, LONGER.encode()))
    assert save(api, read(account, NOVEMBER.encode()))["counts"]["IMPORTED"] == 4
    assert spent(api) == ALL_DAYS


def test_what_was_changed_deleted_or_left_out_does_not_come_back_with_a_longer_statement(api, add_account, read):
    account = add_account(balance="50000")
    first = read(account, NOVEMBER.encode())
    choose(api, first, next(iter(part(api, first, "SORTED").values())), "SORTED", is_left_out=True)
    save(api, first)
    left = rows(api, "/entries")
    assert api.delete(f"/entries/{left[0]['id']}").status_code == 204
    before = spent(api)
    save(api, read(account, LONGER.encode()))
    assert len(spent(api)) == len(before) + 3


def test_a_typed_transaction_stands_for_one_line_of_all_statements(api, add_account, add_entry, read):
    account = add_account(balance="50000")
    add_entry(account, "200", payee="Groceries", entry_date="2023-11-30")
    save(api, read(account, NOVEMBER.encode()))
    longer = read(account, LONGER.encode())
    # Its first payment of that day is the typed one, and the second is new
    assert (longer["counts"]["IMPORTED"], longer["duplicates"]) == (4, 0)
    save(api, longer)
    assert spent(api) == ALL_DAYS


def test_undoing_a_statement_keeps_the_days_another_one_has_too(api, add_account, read):
    account = add_account(balance="50000")
    first = save(api, read(account, NOVEMBER.encode()))
    longer, third = save(api, read(account, LONGER.encode())), save(api, read(account, LONGER.encode()))
    waiting = read(account, NOVEMBER.encode())
    ids = {item["id"] for item in rows(api, "/entries")}
    assert api.delete(f"/statements/{first['id']}").status_code == 204
    assert {item["id"] for item in rows(api, "/entries")} == ids
    counts = [api.get(f"/statements/{item['id']}").json()["counts"]["IMPORTED"] for item in (longer, third, waiting)]
    assert counts == [0, 7, 4]
    api.delete(f"/statements/{longer['id']}")
    assert {item["id"] for item in rows(api, "/entries")} == ids
    api.delete(f"/statements/{third['id']}")
    assert rows(api, "/entries") == []
    assert api.get(f"/statements/{waiting['id']}").json()["counts"]["IMPORTED"] == 0
    save(api, waiting)
    assert len(rows(api, "/entries")) == 4


def test_the_same_payment_in_another_account_still_counts(api, add_account, read):
    save(api, read(add_account(name="One"), NOVEMBER.encode()))
    assert read(add_account(name="Two"), NOVEMBER.encode())["counts"]["IMPORTED"] == 0


def test_a_saved_import_that_another_one_counts_on_is_only_undone_with_it(api, add_account, read):
    account = add_account(balance="50000")
    save(api, read(account, NOVEMBER.encode()))
    longer = read(account, LONGER.encode())
    save(api, longer)
    saves = [item for item in api.get("/activity").json()["items"] if item["title"].startswith("Saved the statement")]
    alone = api.post("/activity/undo/check", json={"ids": [saves[1]["id"]]}).json()
    assert "covers some of the same days" in alone["problem"]
    both = {"ids": [item["id"] for item in saves]}
    plan = api.post("/activity/undo/check", json=both).json()
    assert plan["problem"] is None
    assert api.post("/activity/undo", json={**both, "later_count": plan["later_count"]}).status_code == 200
    assert rows(api, "/entries") == []


def test_a_fund_bought_from_the_account_is_not_counted_as_spending(api, add_account, make_fund, read):
    from tests.helpers import weekday_navs, write_navs

    account = add_account(balance="50000")
    make_fund()
    write_navs(100, weekday_navs(date(2024, 1, 1), date(2024, 1, 31)))
    bought = {
        "scheme_code": 100,
        "txn_type": "BUY",
        "txn_date": "2024-01-03",
        "amount": "5000",
        "account_id": account["id"],
    }
    assert api.post("/transactions", json=bought).status_code == 201
    text = "Date,Narration,Debit,Credit\n03/01/24,ACH D- INDIAN CLEARING CORP-0001,5000,\n"
    statement = read(account, text.encode())
    assert statement["counts"]["KNOWN"] == 1


def test_card_bills_and_cash_become_transfers(api, add_account, read):
    bank = add_account(balance="50000")
    card = add_account("Visa", "0", type="CREDIT_CARD", last4="9876")
    cash = add_account("Cash", "0", type="CASH")
    text = "Date,Narration,Debit,Credit\n09/01/24,BIL/ONL/1/CREDIT CARD PAYMENT,9000,\n10/01/24,ATM WDL MG ROAD,500,\n"
    save(api, read(bank, text.encode()))
    assert (balance(api, card), balance(api, cash), balance(api, bank)) == ("9000.00", "500.00", "40500.00")
    statement = read(card, files.card())
    assert statement["names_account"] is True
    assert list(part(api, statement, "KNOWN")) == ["card bill paid"]  # it is the transfer from the bank
    save(api, statement)
    assert balance(api, card) == "-12450.00"  # the total due, whatever the card had before
    assert api.get("/entries/spending").json()["total"] == "1061.00"


def test_a_transfer_without_its_other_account_is_left_out(api, add_account, read):
    card = add_account("Visa", "0", type="CREDIT_CARD")
    statement = read(card, files.card())
    group = part(api, statement, "SORTED")["card bill paid"]
    assert choose(api, statement, group, "SORTED", kind="TRANSFER").status_code == 200
    assert save(api, statement)["counts"]["LEFT_OUT"] == 1
    assert "TRANSFER" not in {item["kind"] for item in rows(api, "/entries")}


OLDER = """Date,Narration,Debit,Credit,Balance
01/11/23,UPI/1/SWIGGY/x,100,,900
30/11/23,UPI/2/SWIGGY/x,200,,700
"""
OLDEST = """Date,Narration,Debit,Credit,Balance
01/10/23,UPI/1/SWIGGY/x,500,,1500
31/10/23,UPI/2/SWIGGY/x,500,,1000
"""
BETWEEN = """Date,Narration,Debit,Credit,Balance
05/12/23,SALARY,,9000,9700
31/12/23,UPI/2/ZEPTO/x,700,,9000
"""


def corrections(api):
    return [(item["entry_date"], item["amount"]) for item in rows(api, "/entries", kind="CORRECTION")]


def test_an_account_can_start_with_an_older_statement(api, add_account, read):
    account = add_account(balance="9000", opened_on="2024-01-01")
    statement = read(account, OLDER.encode())
    assert statement["can_start_here"] is True
    save(api, statement, start_here=True)
    now = api.get(f"/accounts/{account['id']}").json()
    assert (now["opened_on"], now["opening_balance"], now["balance"]) == ("2023-11-01", "1000.00", "9000.00")
    assert corrections(api) == [("2024-01-01", "8300.00")]  # the month that is still missing

    between = read(account, BETWEEN.encode())
    save(api, between)
    assert (balance(api, account), corrections(api)) == ("9000.00", [])
    api.delete(f"/statements/{between['id']}")
    assert (balance(api, account), corrections(api)) == ("9000.00", [("2024-01-01", "8300.00")])


def on_days(api, account, *days):
    found = [api.get(f"/accounts/{account['id']}/history", params={"since": day, "until": day}).json() for day in days]
    return [points[-1]["balance"] for points in found]


def test_the_balance_stays_until_the_next_transaction(api, add_account, add_entry, read):
    """November is imported and December is missing until the first transaction that was typed."""
    account = add_account(balance="9000", opened_on="2023-12-01")
    add_entry(account, "100", payee="Dinner", entry_date="2023-12-12")
    save(api, read(account, OLDER.encode()), start_here=True)
    assert corrections(api) == [("2023-12-12", "8300.00")]
    days = on_days(api, account, "2023-11-30", "2023-12-01", "2023-12-11", "2023-12-12")
    assert (days, balance(api, account)) == ([700, 700, 700, 8900], "8900.00")
    # The correction comes first on its day
    lines = api.get(f"/accounts/{account['id']}/statement").json()["items"]
    assert [(line["label"], line["balance"]) for line in lines[:2]] == [
        ("Dinner", "8900.00"),
        ("Balance correction", "9000.00"),
    ]


def test_a_statement_that_follows_moves_the_gap_behind_it(api, add_account, add_entry, read):
    account = add_account(balance="9000", opened_on="2024-01-10")
    add_entry(account, "100", payee="Dinner", entry_date="2024-01-15")
    save(api, read(account, OLDER.encode()), start_here=True)
    follows = "Date,Narration,Debit,Credit,Balance\n05/12/23,SALARY,,300,1000\n"
    december = read(account, follows.encode())
    save(api, december)
    assert (corrections(api), balance(api, account)) == ([("2024-01-15", "8000.00")], "8900.00")
    assert on_days(api, account, "2023-12-05", "2024-01-14") == [1000, 1000]
    api.delete(f"/statements/{december['id']}")
    assert (corrections(api), balance(api, account)) == ([("2024-01-15", "8300.00")], "8900.00")


def test_a_month_missing_in_between_is_filled_where_it_is_missing(api, add_account, read):
    account = add_account(balance="9000", opened_on="2024-01-01")
    save(api, read(account, OLDER.encode()), start_here=True)
    late = "Date,Narration,Debit,Credit,Balance\n20/12/23,SALARY,,1000,9500\n31/12/23,RENT,500,,9000\n"
    saved = save(api, read(account, late.encode()))
    assert corrections(api) == [("2023-12-20", "7800.00")]
    assert (saved["closing_balance"], on_days(api, account, "2023-12-19", "2023-12-20", "2023-12-31")) == (
        "9000.00",
        [700, 9500, 9000],
    )


def test_starting_the_account_later_again_leaves_the_gap_out(api, add_account, add_entry, read):
    account = add_account(balance="9000", opened_on="2024-01-01")
    add_entry(account, "100", payee="Dinner", entry_date="2024-01-15")
    save(api, read(account, OLDER.encode()), start_here=True)
    details = {"type": account["type"], "name": account["name"], "opening_balance": "9000", "opened_on": "2024-01-01"}
    assert api.put(f"/accounts/{account['id']}", json=details).status_code < 300
    assert balance(api, account) == "8900.00"


def test_every_line_is_listed_from_the_earliest(api, add_account, read):
    account = add_account(balance="50000")
    statement = read(account, files.ruled())  # printed with the newest first
    lines = rows(api, f"/statements/{statement['id']}/all")
    assert [line["line_date"] for line in lines] == ["2024-01-04", "2024-01-07", "2024-01-09"]
    assert lines[-1]["balance"] == statement["closing_balance"]
    assert sum(line["part"] == "ASK" for line in lines) == statement["counts"]["ASK"]
    for line in lines:
        group = line["group"]
        assert part(api, statement, line["part"])[group["key"]] == group


def test_no_balance_is_shown_when_lines_are_missing(api, add_account, read):
    text = "Date,Narration,Debit,Credit,Balance\n05/01/24,TEA,20,,980\n06/01/24,TEA,20,,900\n"
    statement = read(add_account(), text.encode())
    assert statement["breaks"] == 1
    assert [line["balance"] for line in rows(api, f"/statements/{statement['id']}/all")] == [None, None]


def test_without_that_choice_older_lines_leave_the_balance_alone(api, add_account, read):
    account = add_account(balance="9000", opened_on="2024-01-01")
    save(api, read(account, OLDER.encode()))
    assert (balance(api, account), len(rows(api, "/entries"))) == ("9000.00", 2)


@pytest.mark.parametrize("undo_first", [0, 1])
def test_undoing_statements_in_any_order_restores_the_account(api, add_account, read, undo_first):
    account = add_account(balance="9000", opened_on="2024-01-01")
    statements = [read(account, OLDER.encode())]
    save(api, statements[0], start_here=True)
    statements.append(read(account, OLDEST.encode()))
    save(api, statements[1], start_here=True)
    assert balance(api, account) == "9000.00"
    assert api.delete(f"/statements/{statements[undo_first]['id']}").status_code == 204
    assert balance(api, account) == "9000.00"
    api.delete(f"/statements/{statements[1 - undo_first]['id']}")
    now = api.get(f"/accounts/{account['id']}").json()
    assert (now["opened_on"], now["opening_balance"], now["balance"]) == ("2024-01-01", "9000.00", "9000.00")
    assert rows(api, "/entries") == []


def test_undoing_keeps_what_was_typed(api, add_account, add_entry, read):
    account = add_account(balance="50000")
    add_entry(account, "450", payee="Dinner", entry_date="2024-01-01")
    saved = save(api, read(account, files.hdfc()))
    api.delete(f"/statements/{saved['id']}")
    assert ([item["payee"] for item in rows(api, "/entries")], balance(api, account)) == (["Dinner"], "49550.00")


def test_an_imported_transaction_can_be_deleted_by_itself(api, add_account, read):
    account = add_account(balance="50000")
    saved = save(api, read(account, files.hdfc()))
    entry = rows(api, "/entries")[0]
    assert api.delete(f"/entries/{entry['id']}").status_code == 204
    assert api.delete(f"/statements/{saved['id']}").status_code == 204


def test_a_statement_of_another_account_is_noticed(api, add_account, read):
    assert read(add_account(last4="5555"), files.hdfc())["names_account"] is False


def test_lines_in_the_future_are_not_added(api, add_account, give):
    text = "Date,Narration,Debit,Credit\n05/03/24,TEA,20,\n"
    response = give(add_account(), text.encode())
    assert response.status_code == 422 and "future" in response.json()["detail"]


def test_choices_that_make_no_sense_are_refused(api, add_account, read):
    account = add_account(balance="50000")
    statement = read(account, files.hdfc())
    group = part(api, statement, "ASK")["rahul sharma"]
    food = category(api, "FOOD")
    assert choose(api, statement, group, kind="INCOME").status_code == 422
    assert choose(api, statement, group).status_code == 422
    assert choose(api, statement, group, kind="EXPENSE", remember=True).status_code == 422
    assert choose(api, statement, group, kind="TRANSFER", other_account_id=account["id"]).status_code == 422
    assert choose(api, statement, {**group, "key": "nobody"}, kind="EXPENSE", category_id=food).status_code == 404


def test_nobody_else_can_see_or_change_a_statement(api, other_api, add_account, read, give):
    account = add_account(balance="50000")
    statement = read(account, files.hdfc())
    at = f"/statements/{statement['id']}"
    assert give(account, files.hdfc(), client=other_api).status_code == 404
    assert other_api.get("/statements").json()["total"] == 0
    assert other_api.get(at).status_code == 404
    assert other_api.get(f"{at}/groups", params={"part": "ASK"}).status_code == 404
    assert other_api.post(f"{at}/save", json={}).status_code == 404
    assert other_api.delete(at).status_code == 404
    assert other_api.get(f"/accounts/{account['id']}/statement/file").status_code == 404
    theirs = add_account("Theirs", client=other_api)
    group = part(api, statement, "ASK")["rahul sharma"]
    assert choose(api, statement, group, kind="TRANSFER", other_account_id=theirs["id"]).status_code == 404


def test_long_statements_come_in_pages_of_thirty(api, add_account, read):
    lines = [f"05/01/24,UPI/{n}/SHOP {chr(65 + n // 26)}{chr(65 + n % 26)}X/x,{n + 1},\n" for n in range(70)]
    statement = read(add_account(), ("Date,Narration,Debit,Credit\n" + "".join(lines)).encode())
    assert statement["asks"] == 70
    first = api.get(f"/statements/{statement['id']}/groups", params={"part": "ASK"}).json()
    assert (len(first["items"]), first["total"], first["items"][0]["total"]) == (30, 70, "70.00")


def test_an_account_with_a_statement_is_closed_rather_than_deleted(api, add_account, read):
    account = add_account(balance="50000")
    read(account, files.hdfc())
    assert api.delete(f"/accounts/{account['id']}").status_code == 409


# ---------- Taking a statement out ----------


def test_an_account_is_downloaded_as_csv(api, add_account, add_entry):
    account = add_account()
    add_entry(account, "100", payee="Swiggy", entry_date="2024-01-05")
    add_entry(account, "50", payee="=HYPERLINK(1)", kind="INCOME", entry_date="2024-01-08")
    url = f"/accounts/{account['id']}/statement/file"
    text = api.get(url).text.lstrip("\ufeff").splitlines()
    assert text[0] == "Date,Description,Category,Subcategory,Note,Money out,Money in,Balance"
    assert text[1].startswith("2024-01-05,Swiggy,") and text[1].endswith(",100.00,,9900.00")
    assert text[2].startswith("2024-01-08,'=HYPERLINK(1)") and text[2].endswith(",50.00,9950.00")
    assert len(api.get(url, params={"since": "2024-01-06"}).text.splitlines()) == 2
    assert api.get(url, params={"since": "2024-01-06", "until": "2024-01-01"}).status_code == 422


def test_a_downloaded_statement_can_be_imported_again(api, add_account, add_entry, read):
    account = add_account()
    add_entry(account, "100", payee="Swiggy", entry_date="2024-01-05")
    content = api.get(f"/accounts/{account['id']}/statement/file").content
    copy = add_account("Copy")
    statement = read(copy, content, name="kosh.csv")
    assert (statement["lines"], statement["breaks"], statement["closing_balance"]) == (1, 0, "9900.00")


def test_plain_names_are_what_groups_are_made_of():
    assert plain("SWIGGY ") == plain("Swiggy")


# ---------- Which account a file is for ----------

CARD_CSV = """ICICI Bank Credit Card,,,
Card Number,4315XXXXXXXX2005,,
Statement Date,18/01/2024,Payment Due Date,05/02/2024
Total Amount Due,"9,362.00 Dr",Credit Limit,"1,50,000.00"
Date,Transaction Details,Amount,Type
04/01/2024,SWIGGY,412.00,Dr
09/01/2024,PAYMENT RECEIVED,1000.00,Cr
"""
SHORT = "Date,Narration,Debit,Credit,Balance\n05/01/24,UPI/1/AXIS BANK/x,20,,980\n"


@pytest.fixture
def look(api):
    def send(content, name="statement.pdf", password=None, client=api):
        data = {"password": password} if password else {}
        return client.post("/statements/look", data=data, files={"file": (name, content)})

    return send


@pytest.mark.parametrize(
    ("content", "name", "bank", "last4", "is_card"),
    [
        (files.hdfc(), "a.pdf", "HDFC Bank", "1234", False),
        (files.HDFC_CSV.encode(), "a.csv", "HDFC Bank", None, False),
        (files.card(), "a.pdf", None, "9876", True),
        (CARD_CSV.encode(), "a.csv", "ICICI Bank", "2005", True),
        (SHORT.encode(), "KotakBank-january_2024.csv", "Kotak Mahindra Bank", None, False),
        (SHORT.encode(), "a.csv", None, None, False),  # a bank that was paid isn't the bank of the account
        ((SHORT + "Write to help@axisbank.com").encode(), "a.csv", "Axis Bank", None, False),
        (("Account No: 50100012344321 01/01/24\n" + SHORT).encode(), "a.csv", None, "4321", False),
        (("Account No: " + "x" * 5000 + "\n" + SHORT).encode(), "a.csv", None, None, False),
        (
            ("IFSC Code: SBIN0001234\nA/c No. : XXXXXXX4321\n" + SHORT).encode(),
            "a.csv",
            "State Bank of India",
            "4321",
            False,
        ),
    ],
)
def test_a_file_says_whose_statement_it_is(api, look, content, name, bank, last4, is_card):
    found = look(content, name).json()
    assert (found["bank"], found["last4"], found["is_card"]) == (bank, last4, is_card)
    assert (found["account_id"], found["match"], found["possible"]) == (None, None, 0)
    assert api.get("/statements").json()["total"] == 0


def test_a_statement_is_matched_by_number_then_bank_then_what_is_left(api, add_account, look):
    def matched(content, name="a.pdf"):
        found = look(content, name).json()
        return found["account_id"], found["match"], found["possible"]

    first = add_account(name="Everyday")
    assert matched(files.hdfc()) == (first["id"], "ONLY", 1)
    axis = add_account(name="Axis salary")
    hdfc = add_account(name="Savings", bank="HDFC Bank")
    assert matched(files.hdfc()) == (hdfc["id"], "BANK", 1)
    second = add_account(name="HDFC joint")
    assert matched(files.hdfc()) == (None, None, 2)
    numbered = add_account(name="Mine", bank="HDFC Bank", last4="1234")
    assert matched(files.hdfc()) == (numbered["id"], "NUMBER", 1)
    assert matched(SHORT.encode(), "axis.csv") == (axis["id"], "BANK", 1)
    assert second["id"] != hdfc["id"]
    # A card is never matched with a bank account
    assert matched(files.card()) == (None, None, 0)
    card = add_account(name="Regalia", type="CREDIT_CARD", balance="0")
    assert matched(files.card()) == (card["id"], "ONLY", 1)


def test_an_account_with_another_number_is_not_suggested(add_account, look):
    add_account(bank="HDFC Bank", last4="9999")
    assert look(files.hdfc()).json()["account_id"] is None


def test_looking_asks_for_the_password_and_sees_only_own_accounts(add_account, other_api, look):
    add_account(bank="HDFC Bank", last4="1234")
    assert look(files.hdfc("Asha1990")).status_code == 423
    assert look(files.hdfc("Asha1990"), password="guess").status_code == 423
    assert look(files.hdfc("Asha1990"), password="Asha1990").json()["match"] == "NUMBER"
    assert look(files.hdfc(), client=other_api).json()["account_id"] is None


def test_a_card_statement_fills_in_what_the_user_left_empty(api, add_account, read):
    card = add_account(name="Mine", type="CREDIT_CARD", balance="0", due_day=9)
    statement = read(card, CARD_CSV.encode(), name="january.csv")
    now = api.get(f"/accounts/{card['id']}").json()
    assert (now["bank"], now["last4"], now["credit_limit"]) == ("ICICI Bank", "2005", "150000.00")
    assert (now["statement_day"], now["due_day"]) == (18, 9)  # what was typed stays
    assert (statement["closing_balance"], statement["until"]) == ("-9362.00", "2024-01-18")
    assert statement["has_balance"] is False  # the total due doesn't prove that every line was read


def test_the_summary_of_a_card_is_read_beside_or_below_its_labels():
    below = statement_reader.read(files.card(), None).summary
    assert (below.due, below.due_on, below.limit) == (Decimal(12450), date(2024, 2, 5), None)
    beside = statement_reader.read(CARD_CSV.encode(), None).summary
    assert (beside.due, beside.due_on) == (Decimal(9362), date(2024, 2, 5))
    assert (beside.limit, beside.printed_on) == (Decimal(150000), date(2024, 1, 18))
    assert statement_reader.read(files.hdfc(), None).summary.due is None


# ---------- The bill of a card ----------


def kotak(*lines: tuple[str, str, str], before: str | None = None, due: str, day: str) -> bytes:
    """A card with its headings between the payments, and its loans once more below them."""
    pdf = files.Printed()
    pdf.row(("Credit Card Statement", 30))
    pdf.row((f"Statement Date: {day}", 30))
    if before is not None:
        pdf.row(("Previous Amount Due", 30), (before, 540, "r"))
    pdf.row(("Total Amount Due", 30), (due, 540, "r"), step=40)
    pdf.row(("Date", 30), ("Transaction Details", 110), ("Amount (Rs.)", 540, "r"))
    for on, text, amount in lines:
        pdf.row(*([(on, 30)] if on else []), (text, 110 if on else 30), (amount, 540, "r"))
    return pdf.done()


BOUGHT = ("05/01/2024", "IBIBO GROUP PVT LTD GURGAON IN (Convert To EMI)", "9,000.00")
SPLIT = [
    ("17/01/2024", "ANTHROPIC* CLAUDE SUB ANTHROPIC.COM CA", "2,000.00"),
    ("", "EMI & Loans", ""),
    ("08/01/2024", "EMI CONV IBIBO GROUP PVT LTD G(003)", "9,000.00 Cr"),
    ("08/01/2024", "EMI PRIN FOR IBIBO GROUP PVT (001/003)", "3,000.00"),
    ("08/01/2024", "EMI INT-IBIBO GROUP PVT LTD (001/003)", "100.00"),
]
LOAN = ("08/01/2024", "IBIBO GROUP PVT LTD GURGAON IN", "9,000.00")
OLD_LOAN = ("08/11/2023", "IBIBO GROUP PVT LTD GURGAON IN", "9,000.00")


@pytest.mark.parametrize("before", ["1,000.00", None])
@pytest.mark.parametrize("loan", [LOAN, OLD_LOAN])
def test_a_purchase_on_emi_is_not_read_twice(api, add_account, read, before, loan):
    card = add_account("Kotak", "0", type="CREDIT_CARD")
    statement = read(card, kotak(BOUGHT, *SPLIT, loan, before=before, due="6,100.00", day="20/01/2024"))
    assert (statement["lines"], statement["closing_balance"]) == (5, "-6100.00")
    assert statement["off_by"] == ("0.00" if before else None)


def test_the_bill_decides_whether_a_second_purchase_is_real(api, add_account, read):
    card = add_account("Kotak", "0", type="CREDIT_CARD")
    both = read(card, kotak(BOUGHT, *SPLIT, LOAN, before="1,000.00", due="15,100.00", day="20/01/2024"))
    assert (both["lines"], both["off_by"]) == (6, "0.00")


def test_a_payment_that_is_missing_from_a_bill_is_said(api, add_account, read):
    card = add_account("Kotak", "0", type="CREDIT_CARD")
    one = ("05/01/2024", "TEA STALL", "100.00")
    assert read(card, kotak(one, before="0.00", due="600.00", day="20/01/2024"))["off_by"] == "-500.00"


def test_headings_and_offers_are_not_part_of_a_payment(api, add_account, read):
    card = add_account("Kotak", "0", type="CREDIT_CARD")
    statement = read(card, kotak(BOUGHT, *SPLIT, before="1,000.00", due="6,100.00", day="20/01/2024"))
    lines = {line["payee"]: line for line in rows(api, f"/statements/{statement['id']}/all")}
    assert lines["Anthropic"]["description"] == "ANTHROPIC* CLAUDE SUB ANTHROPIC.COM CA"
    assert (lines["Anthropic"]["category_name"], lines["Anthropic"]["subcategory_name"]) == (
        "Subscriptions",
        "AI tools",
    )
    bought = next(line for line in lines.values() if line["description"].startswith("IBIBO"))
    assert bought["category_name"] != "Loan repayments"


@pytest.mark.parametrize("text", ["BD016335BANAAAACMPUZ", "PU016301TWXT4CAL4821", "PAYMENT RECEIVED-ONLINE"])
def test_a_card_that_is_paid_back_is_neither_income_nor_spending(api, add_account, read, text):
    """Two accounts could have paid it, so it isn't a transfer."""
    for name in ("HDFC", "SBI"):
        add_account(name)
    card = add_account("Visa", "0", type="CREDIT_CARD")
    statement = read(card, f"Date,Description,Amount\n05/01/2024,{text},500.00 Cr\n".encode())
    [line] = rows(api, f"/statements/{statement['id']}/all")
    assert (line["kind"], line["category_name"], line["part"]) == ("INCOME", "Credit card payment", "SORTED")
    save(api, statement)
    month = api.get("/wealth").json()["month"]
    assert (D(month["income"]), D(month["spent"])) == (0, 0)


def test_paying_a_card_that_is_not_in_the_app_is_spending(api, add_account, add_entry):
    bank = add_account()
    ids = {item["key"]: item["id"] for item in api.get("/categories").json()}
    add_entry(bank, "500", payee="CRED", category_id=ids["CARD_PAYMENT"])
    add_entry(bank, "20", payee="Tea")
    assert api.get("/entries/spending").json()["total"] == "520.00"
    add_account("Visa", "0", type="CREDIT_CARD")
    assert api.get("/entries/spending").json()["total"] == "20.00"


# ---------- Rules and statements that wait ----------

CLAUDE = "Date,Narration,Debit,Credit\n{day},ANTHROPIC CLAUDE SUB,2000,\n"


def claude(api, read, account, *days):
    return [read(account, CLAUDE.format(day=day).encode()) for day in days]


def counts_as(api, statement):
    [line] = rows(api, f"/statements/{statement['id']}/all")
    return line["category_name"], line["subcategory_name"]


def test_an_answer_reaches_statements_that_wait_and_earlier_guesses(api, add_account, read):
    account = add_account(opened_on="2023-10-01")
    first, second, third, other = claude(api, read, account, "17/11/23", "17/12/23", "17/01/24", "18/01/24")
    save(api, first)  # with the guess of the built-in list
    ids = {item["key"]: item["id"] for item in api.get("/categories").json()}
    [group] = part(api, other, "SORTED").values()
    choose(api, other, group, "SORTED", kind="EXPENSE", category_id=ids["BOOKS"])
    [group] = part(api, second, "SORTED").values()
    choose(api, second, group, "SORTED", kind="EXPENSE", category_id=ids["SOFTWARE"], remember=True)
    software = ("Bills and recharges", "Apps and cloud storage")
    assert counts_as(api, third) == software
    assert counts_as(api, other) == ("Education", "Books and stationery")  # sorted by hand
    [entry] = rows(api, "/entries")
    assert entry["category_id"] == ids["SOFTWARE"]


def test_a_rule_that_is_written_reaches_statements_that_wait(api, add_account, read):
    [statement] = claude(api, read, add_account(opened_on="2023-10-01"), "17/01/24")
    ids = {item["key"]: item["id"] for item in api.get("/categories").json()}
    rule = {"kind": "EXPENSE", "match": "KEYWORD", "text": "claude", "category_id": ids["WORK"], "apply_to": "NONE"}
    assert api.post("/rules", json=rule).status_code == 201
    assert counts_as(api, statement) == ("Other", "Work expenses")
