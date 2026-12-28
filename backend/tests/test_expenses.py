"""Categories, remembered payees, warnings, the five second limit and the spending report. Today is 31 January 2024."""

from datetime import date, datetime

import pytest

from app.calculations.payees import contains, longest_match, plain
from app.services import rate_limiter
from app.services.rate_limiter import entry_throttle


@pytest.fixture
def categories(api):
    """The id of each category by its name, for names that several have the main one or the first."""
    listed = api.get("/categories").json()
    return {item["name"]: item["id"] for item in reversed(listed)}


def suggest(api, payee, **more) -> dict:
    return api.get("/categories/suggestion", params={"payee": payee, **more}).json()


# ---------- Matching words ----------


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("  SWIGGY*Instamart ", "swiggy instamart"),
        ("Domino's", "dominos"),
        ("McDonald’s", "mcdonalds"),
        ("ramesh.k@okaxis", "ramesh k okaxis"),
        ("चाय-वाला", "चाय वाला"),
        ("***", ""),
        (None, ""),
    ],
)
def test_payees_are_reduced_to_plain_words(text, expected):
    assert plain(text) == expected


def test_only_whole_words_match():
    assert contains("ola cabs", "ola")
    assert not contains("coca cola", "ola")
    assert not contains("ola", "")
    assert longest_match("amazon fresh", ["amazon", "amazon fresh"]) == "amazon fresh"
    assert longest_match("vi", ["vi"]) == "vi"
    assert longest_match("vi menswear", ["vi"]) is None


# ---------- Which category ----------


@pytest.mark.parametrize(
    ("payee", "category", "subcategory"),
    [
        ("Swiggy", "Restaurants and food delivery", "Food delivery"),
        ("SWIGGY INSTAMART", "Home", "Groceries"),
        ("zomato@hdfcbank", "Restaurants and food delivery", "Food delivery"),
        ("Blinkit", "Home", "Groceries"),
        ("Amazon", "Shopping", None),  # it sells everything, so only the main category is certain
        ("Amazon Fresh", "Home", "Groceries"),
        ("Jio", "Bills and recharges", "Mobile"),
        ("JioMart", "Home", "Groceries"),
        ("Delhi Metro", "Transport", "Metro, bus and local train"),
        ("HP", "Vehicle", "Fuel"),
        ("HP Gas", "Home", "Energy and utilities"),
        ("Wine shop", "Bar and cafe", "Alcohol"),
        ("Groww", "Investments", "Financial investments"),
        ("Netflix", "Entertainment", "Streaming and music"),
        ("Apollo", "Health", None),
        ("IRCTC", "Travel", "Trains"),
        ("electricity bill", "Home", "Energy and utilities"),
        ("House rent", "Home", "Rent"),
        ("car insurance", "Vehicle", "Vehicle insurance"),
        ("insurance", "Insurance", None),
    ],
)
def test_known_merchants_and_words(api, add_account, add_entry, payee, category, subcategory):
    entry = add_entry(add_account(), payee=payee)
    assert (entry["category_name"], entry["subcategory_name"]) == (category, subcategory)
    assert suggest(api, payee)["category_id"] == entry["category_id"]


def test_unknown_payees_are_not_guessed(api):
    for payee in ("Ramesh", "Coca Cola", ""):
        assert suggest(api, payee) == {"category_id": None, "reason": "UNKNOWN", "options": []}


def test_the_note_helps_when_the_payee_does_not(api, categories):
    assert suggest(api, "Ramesh", note="petrol")["category_id"] == categories["Fuel"]


def test_income_is_not_taken_for_a_purchase(api, categories):
    assert suggest(api, "Acme salary", kind="INCOME")["category_id"] == categories["Wage and invoices"]
    assert suggest(api, "Swiggy", kind="INCOME")["reason"] == "UNKNOWN"


def test_the_first_match_wins(api, categories):
    """Answer about the payee, then the user's words, then the merchant list, then what it was for."""
    assert suggest(api, "Swiggy")["reason"] == "MERCHANT"
    api.post("/rules", json={"match": "KEYWORD", "text": "swiggy", "category_id": categories["Other"]})
    assert suggest(api, "Swiggy") == {"category_id": categories["Other"], "reason": "KEYWORD", "options": []}
    api.post("/rules", json={"match": "PAYEE", "text": "Swiggy", "category_id": categories["Travel"]})
    assert suggest(api, "swiggy") == {"category_id": categories["Travel"], "reason": "REMEMBERED", "options": []}
    assert suggest(api, "Swiggy Genie")["reason"] == "KEYWORD"
    assert suggest(api, "Ramesh", note="rent")["reason"] == "WORDS"


# ---------- Asking once ----------


def test_an_unknown_payee_is_asked_about_once(api, categories, add_account, add_entry):
    hdfc = add_account()
    earlier = add_entry(hdfc, payee="Ramesh")
    assert earlier["category_id"] is None
    food = categories["Restaurants and food delivery"]
    add_entry(hdfc, payee="RAMESH", category_id=food, remember="ALWAYS")
    # The earlier payment is sorted as well, and the next one isn't asked about
    assert {item["category_id"] for item in api.get("/entries").json()["items"]} == {food}
    assert suggest(api, "ramesh") == {"category_id": food, "reason": "REMEMBERED", "options": []}
    assert add_entry(hdfc, payee="Ramesh")["category_id"] == food
    [rule] = api.get("/rules").json()["items"]
    assert (rule["text"], rule["used"]) == ("RAMESH", 3)


def test_ask_each_time_keeps_asking_even_for_a_known_merchant(api, categories, add_account, add_entry):
    hdfc = add_account()
    add_entry(hdfc, payee="Amazon", category_id=categories["Education"], remember="ASK")
    assert suggest(api, "Amazon") == {
        "category_id": None,
        "reason": "ASK",
        "options": [categories["Shopping"]],
    }
    assert add_entry(hdfc, payee="Amazon")["category_id"] is None


def test_just_this_once_remembers_nothing(api, categories, add_account, add_entry):
    add_entry(add_account(), payee="Ramesh", category_id=categories["Home"])
    assert suggest(api, "Ramesh")["reason"] == "UNKNOWN"
    assert api.get("/rules").json()["items"] == []


def test_a_new_answer_replaces_the_old_one(api, categories, add_account, add_entry):
    hdfc = add_account()
    add_entry(hdfc, payee="Ramesh", category_id=categories["Home"], remember="ALWAYS")
    add_entry(hdfc, payee="Ramesh", category_id=categories["Health"], remember="ALWAYS")
    assert suggest(api, "Ramesh")["category_id"] == categories["Health"]
    assert api.get("/rules").json()["total"] == 1
    # Sorted payments stay where they were put
    assert api.get("/entries", params={"category_id": categories["Home"]}).json()["total"] == 1


def test_answers_belong_to_one_user(api, other_api, categories, add_account, add_entry):
    add_entry(add_account(), payee="Ramesh", category_id=categories["Home"], remember="ALWAYS")
    assert suggest(other_api, "Ramesh")["reason"] == "UNKNOWN"
    assert other_api.get("/rules").json()["items"] == []
    rule = api.get("/rules").json()["items"][0]["id"]
    assert other_api.put(f"/rules/{rule}", json={"match": "PAYEE", "text": "x"}).status_code == 404
    assert other_api.delete(f"/rules/{rule}").status_code == 404
    assert other_api.patch(f"/categories/{categories['Home']}", json={"name": "x"}).status_code == 404
    rule = {"match": "PAYEE", "text": "x", "category_id": categories["Home"]}
    assert other_api.post("/rules", json=rule).status_code == 404


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"payee": None, "remember": "ALWAYS"}, "Enter who it was paid to"),
        ({"payee": "***", "remember": "ASK"}, "letters or numbers"),
        ({"payee": "Ramesh", "remember": "ALWAYS", "category_id": None}, "Choose the category to remember"),
    ],
)
def test_there_must_be_something_to_remember(api, categories, add_account, change, message):
    details = {"kind": "EXPENSE", "account_id": add_account()["id"], "amount": "5", "entry_date": "2024-01-31"}
    response = api.post("/entries", json={**details, "category_id": categories["Home"], **change})
    assert response.status_code == 422
    assert message in response.text


# ---------- Rules and categories ----------


def test_changing_a_rule_can_update_past_transactions(api, categories, add_account, add_entry):
    hdfc = add_account()
    home, gifts, health = categories["Home"], categories["Gifts and donations"], categories["Health"]
    add_entry(hdfc, payee="Ramesh Kumar", category_id=home)
    add_entry(hdfc, payee="Ramesh Kumar", category_id=None)
    add_entry(hdfc, payee="Suresh")
    word = {"match": "KEYWORD", "text": "Ramesh", "category_id": gifts}
    created = api.post("/rules", json={**word, "apply_to": "UNCATEGORISED"}).json()
    assert (created["used"], created["changed"]) == (2, 1)
    rule = f"/rules/{created['id']}"
    assert api.put(rule, json={**word, "category_id": health}).json()["changed"] == 0
    assert api.put(rule, json={**word, "category_id": health, "apply_to": "ALL"}).json()["changed"] == 2
    assert api.get("/entries", params={"category_id": health}).json()["total"] == 2


def test_an_answer_about_a_payee_is_not_overruled_by_a_word(api, categories, add_account, add_entry):
    hdfc = add_account()
    add_entry(hdfc, payee="Ramesh", category_id=categories["Home"], remember="ALWAYS")
    word = {"match": "KEYWORD", "text": "ramesh", "category_id": categories["Gifts and donations"], "apply_to": "ALL"}
    assert api.post("/rules", json=word).json()["used"] == 0


def test_rules_are_checked_and_can_be_deleted(api, categories):
    word = {"match": "KEYWORD", "text": "gulab", "category_id": categories["Other"]}
    assert api.post("/rules", json={**word, "category_id": None}).status_code == 422
    assert api.post("/rules", json={**word, "text": "?!"}).status_code == 422
    created = api.post("/rules", json=word)
    assert created.status_code == 201
    assert api.post("/rules", json={**word, "text": "GULAB "}).status_code == 409
    assert api.delete(f"/rules/{created.json()['id']}").status_code == 204
    assert suggest(api, "gulab")["reason"] == "UNKNOWN"


def test_rules_come_in_pages_and_can_be_searched(api, categories):
    for word in ("chai", "samosa", "vada pav"):
        api.post("/rules", json={"match": "KEYWORD", "text": word, "category_id": categories["Other"]})
    page = api.get("/rules?limit=1&offset=1").json()
    assert (page["total"], [rule["text"] for rule in page["items"]]) == (3, ["samosa"])
    assert api.get("/rules?q=VADA").json()["total"] == 1
    assert api.get("/rules?q=other").json()["total"] == 3


def test_categories_can_be_added_renamed_and_hidden(api, categories, add_account, add_entry):
    assert api.post("/categories", json={"name": "Parties"}).status_code == 201
    assert api.post("/categories", json={"name": "pets"}).status_code == 409
    before = len(api.get("/categories").json())
    food = categories["Restaurants and food delivery"]
    entry = add_entry(add_account(), payee="Swiggy")
    assert entry["category_id"] == categories["Food delivery"]
    api.patch(f"/categories/{food}", json={"name": "Eating out"})
    assert api.get("/entries").json()["items"][0]["category_name"] == "Eating out"
    assert suggest(api, "Zomato")["category_id"] == categories["Food delivery"]
    api.patch(f"/categories/{food}", json={"is_hidden": True})
    assert suggest(api, "Zomato") == {"category_id": None, "reason": "UNKNOWN", "options": []}
    assert len(api.get("/categories").json()) == before


def test_expenses_and_income_share_their_categories(api, categories, add_account, add_entry):
    hdfc, food, wage = add_account(), categories["Restaurants and food delivery"], categories["Wage and invoices"]
    assert add_entry(hdfc, "40", payee="Swiggy", kind="INCOME", category_id=food)["category_id"] == food
    assert add_entry(hdfc, "60", payee="Acme", kind="EXPENSE", category_id=wage)["category_id"] == wage
    # Money that came in is still no spending
    assert [(part["name"], part["amount"]) for part in api.get("/entries/spending").json()["by_category"]] == [
        ("Income", "60.00")
    ]
    rule = {"kind": "INCOME", "match": "PAYEE", "text": "Swiggy", "category_id": food}
    assert api.post("/rules", json=rule).status_code == 201
    assert suggest(api, "Swiggy", kind="INCOME")["category_id"] == food
    assert api.post("/categories", json={"name": "income"}).status_code == 409


# ---------- One every five seconds ----------


@pytest.fixture
def clock(monkeypatch):
    now = [1000.0]
    monkeypatch.setattr(rate_limiter.time, "monotonic", lambda: now[0])
    return now


def test_a_second_transaction_within_five_seconds_is_refused(api, other_api, clock, add_account):
    details = {"kind": "EXPENSE", "account_id": add_account()["id"], "amount": "5", "entry_date": "2024-01-31"}
    assert api.post("/entries", json=details).status_code == 201
    clock[0] += 1.5
    refused = api.post("/entries", json=details)
    assert (refused.status_code, refused.headers["retry-after"]) == (429, "4")
    assert refused.json()["detail"].endswith("Ready in 4 seconds.")
    assert api.get("/entries").json()["total"] == 1
    # Somebody else doesn't wait, and refused tries don't make the wait longer
    theirs = add_account("Theirs", client=other_api)
    assert other_api.post("/entries", json={**details, "account_id": theirs["id"]}).status_code == 201
    clock[0] += 3.5
    assert api.post("/entries", json=details).status_code == 201


def test_a_refused_transaction_does_not_use_up_the_turn(api, clock, add_account):
    details = {"kind": "EXPENSE", "account_id": "unknown", "amount": "5", "entry_date": "2024-01-31"}
    assert api.post("/entries", json=details).status_code == 404
    assert api.post("/entries", json={**details, "account_id": add_account()["id"]}).status_code == 201


def test_editing_and_deleting_do_not_wait(api, clock, add_account):
    details = {"kind": "EXPENSE", "account_id": add_account()["id"], "amount": "5", "entry_date": "2024-01-31"}
    entry = api.post("/entries", json=details).json()["id"]
    assert api.put(f"/entries/{entry}", json=details).status_code == 200
    assert api.delete(f"/entries/{entry}").status_code == 204


def test_two_requests_at_the_same_moment_get_one_turn():
    entry_throttle.reset()
    with entry_throttle.turn(1), pytest.raises(rate_limiter.TooManyAttempts):
        entry_throttle.take(1)


# ---------- Warnings ----------


def warnings(api, account, amount, entry_id=None, **fields) -> list[str]:
    draft = {"account_id": account["id"], "amount": amount, "entry_date": "2024-01-31", **fields}
    query = f"?entry_id={entry_id}" if entry_id else ""
    return [item["text"] for item in api.post(f"/entries/check{query}", json=draft).json()]


def test_a_balance_that_is_too_low_is_pointed_out_but_not_refused(api, add_account, add_entry):
    hdfc = add_account(balance="3200")
    assert warnings(api, hdfc, "3200") == []
    assert warnings(api, hdfc, "4500") == ["HDFC has ₹3,200, and this is ₹4,500."]
    assert warnings(api, hdfc, "4500", kind="INCOME") == []
    entry = add_entry(hdfc, "4500", payee="Croma")
    # While editing, the money it took counts as still there
    assert warnings(api, hdfc, "3000", entry["id"]) == []
    assert warnings(api, hdfc, "3300", entry["id"]) == ["HDFC has ₹3,200, and this is ₹3,300."]


def test_a_card_is_checked_against_its_limit(api, add_account):
    card = add_account("Regalia", "48000", type="CREDIT_CARD", credit_limit="50000")
    assert warnings(api, card, "2000") == []
    assert warnings(api, card, "2500") == ["Regalia has ₹2,000 of its limit left, and this is ₹2,500."]
    no_limit = add_account("Amex", "48000", type="CREDIT_CARD")
    assert warnings(api, no_limit, "900000") == []


def test_the_same_payment_twice_is_pointed_out(api, add_account, add_entry):
    hdfc = add_account()
    entry = add_entry(hdfc, "450", payee="Swiggy")
    twice = ["You already saved ₹450 for Swiggy today."]
    assert warnings(api, hdfc, "450", payee="swiggy") == twice
    assert warnings(api, hdfc, "450") == twice
    assert warnings(api, hdfc, "450", payee="Zomato") == []
    assert warnings(api, hdfc, "450", payee="Swiggy", entry_date="2024-01-30") == []
    assert warnings(api, hdfc, "450", entry["id"], payee="Swiggy") == []


def test_a_date_before_the_account_started_is_pointed_out(api, add_account):
    [text] = warnings(api, add_account(), "99999", entry_date="2023-12-30")
    assert text == "HDFC starts on 01 Jan 2024, so this earlier transaction won't change its balance."


# ---------- Finding ----------


def test_transactions_can_be_searched_and_filtered(api, categories, add_account, add_entry):
    hdfc, icici = add_account(), add_account("ICICI")
    add_entry(hdfc, "1", payee="Swiggy", entry_date="2024-01-05")
    add_entry(icici, "2", payee="100% Ramesh", note="picnic", entry_date="2024-01-10")
    add_entry(hdfc, "3", kind="TRANSFER", to_account_id=icici["id"], entry_date="2024-01-20")
    add_entry(hdfc, "4", kind="INCOME", payee="Acme salary", entry_date="2024-01-31")

    def found(**query):
        return [int(float(item["amount"])) for item in api.get("/entries", params=query).json()["items"]]

    assert found() == [4, 3, 2, 1]
    assert found(q="swig") == [1]
    assert found(q="food") == [1]  # the name of its category
    assert found(q="picnic") == [2]
    assert found(q="%") == [2]
    assert found(kind="INCOME") == [4]
    assert found(account_id=icici["id"]) == [3, 2]
    assert found(uncategorised=True) == [2]
    assert found(since="2024-01-10", until="2024-01-20") == [3, 2]
    assert found(limit=1, offset=1) == [3]


# ---------- The time of a transaction ----------


@pytest.mark.parametrize(
    ("day", "time", "status"),
    [
        ("2024-01-31", "14:05", 201),
        ("2024-01-31", "14:09", 201),  # the clock of a phone can be a little ahead
        ("2024-01-31", "14:30", 422),
        ("2024-01-30", "23:59", 201),
        ("2024-01-31", "25:00", 422),
    ],
)
def test_a_time_that_has_not_come_yet_is_refused(api, monkeypatch, add_account, day, time, status):
    monkeypatch.setattr("app.schemas.entries.now", lambda: datetime(2024, 1, 31, 14, 5))
    details = {"kind": "EXPENSE", "account_id": add_account()["id"], "amount": "10", "entry_date": day}
    response = api.post("/entries", json={**details, "entry_time": time})
    assert response.status_code == status, response.text


def test_the_time_stays_unless_it_is_changed(api, add_account, add_entry):
    account = add_account()
    entry = add_entry(account, entry_time="09:30")
    details = {"kind": "EXPENSE", "account_id": account["id"], "amount": "10", "entry_date": "2024-01-31"}
    at = f"/entries/{entry['id']}"
    assert api.put(at, json=details).json()["entry_time"] == "09:30:00"  # such as when only a category is chosen
    assert api.put(at, json={**details, "entry_time": "10:00"}).json()["entry_time"] == "10:00:00"
    assert api.put(at, json={**details, "entry_time": None}).json()["entry_time"] is None


def test_past_payees_are_offered(api, other_api, add_account, add_entry):
    hdfc = add_account()
    for payee in ("Swiggy", "Swati", "SWATI", "Zepto"):
        add_entry(hdfc, payee=payee)
    assert [(item["payee"].lower(), item["count"]) for item in api.get("/entries/payees?q=sw").json()] == [
        ("swati", 2),
        ("swiggy", 1),
    ]
    assert other_api.get("/entries/payees?q=sw").json() == []


def offered(client, q: str) -> list[str]:
    return [item["note"] for item in client.get("/entries/notes", params={"q": q}).json()]


def test_past_notes_are_offered_to_the_one_who_wrote_them(api, other_api, add_account, add_entry):
    hdfc = add_account()
    for note in ("Flat deposit", "FLAT RENT", "Flat rent", "Paid for the flat", "Dinner", None):
        add_entry(hdfc, note=note)
    # Those that start with it, the most used first and as last written, then those with it further on
    assert offered(api, " flat ") == ["Flat rent", "Flat deposit", "Paid for the flat"]
    assert offered(api, "rent fl") == ["Flat rent"]
    assert (offered(api, ""), offered(api, "%")) == ([], [])
    assert offered(other_api, "flat") == []


# ---------- Spending ----------


def test_spending_is_split_and_compared_with_the_month_before(api, set_today, add_account, add_entry):
    hdfc, icici = add_account(), add_account("ICICI")
    add_entry(hdfc, "1000", payee="Swiggy", entry_date="2023-12-10")
    add_entry(hdfc, "9", payee="Swiggy", entry_date="2023-11-30")
    add_entry(hdfc, "300", payee="Swiggy", entry_date="2024-01-02")
    add_entry(hdfc, "100", payee="SWIGGY", entry_date="2024-01-05")
    add_entry(icici, "600", payee="Ramesh", entry_date="2024-01-31")
    add_entry(icici, "5000", kind="INCOME", payee="Acme salary")
    report = api.get("/entries/spending").json()
    assert (report["total"], report["previous"], report["count"], report["step"]) == ("1000.00", "1000.00", 3, "DAY")
    assert (report["previous_since"], report["previous_until"]) == ("2023-12-01", "2023-12-31")
    assert [(part["name"], part["amount"], part["share"], part["previous"]) for part in report["by_category"]] == [
        ("Without a category", "600.00", 0.6, "0.00"),
        ("Restaurants and food delivery", "400.00", 0.4, "1000.00"),
    ]
    assert [part["amount"] for part in report["by_payee"]] == ["600.00", "400.00"]
    assert [(part["name"], part["ref"]) for part in report["by_account"]] == [
        ("ICICI", icici["id"]),
        ("HDFC", hdfc["id"]),
    ]
    assert len(report["points"]) == 31
    assert sum(point["amount"] for point in report["points"]) == 1000
    assert api.get("/entries/spending", params={"account_id": hdfc["id"]}).json()["total"] == "400.00"


def test_small_payees_are_added_up(api, add_account, add_entry):
    hdfc = add_account()
    for number in range(1, 14):
        add_entry(hdfc, str(number), payee=f"Shop {number}")
    parts = api.get("/entries/spending").json()["by_payee"]
    assert (len(parts), parts[-1]["name"], parts[-1]["amount"]) == (11, "3 others", "6.00")


@pytest.mark.parametrize(
    ("since", "until", "before", "step", "bars"),
    [
        ("2024-01-01", "2024-01-15", ("2023-12-01", "2023-12-15"), "DAY", 15),
        ("2024-01-10", "2024-01-19", ("2023-12-31", "2024-01-09"), "DAY", 10),
        ("2023-10-01", "2023-12-31", ("2023-07-01", "2023-09-30"), "WEEK", 14),
        ("2023-01-01", "2023-12-31", ("2022-01-01", "2022-12-31"), "MONTH", 12),
    ],
)
def test_each_period_has_a_fair_one_before_it(api, since, until, before, step, bars):
    report = api.get("/entries/spending", params={"since": since, "until": until}).json()
    assert (report["previous_since"], report["previous_until"]) == before
    assert (report["step"], len(report["points"])) == (step, bars)


def test_part_of_march_is_compared_with_all_of_a_shorter_february(api, set_today):
    set_today(date(2024, 3, 30))
    report = api.get("/entries/spending").json()
    assert (report["previous_since"], report["previous_until"]) == ("2024-02-01", "2024-02-29")


def test_a_period_that_ends_before_it_starts_is_refused(api):
    assert api.get("/entries/spending?since=2024-01-20&until=2024-01-10").status_code == 422
