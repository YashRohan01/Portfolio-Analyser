"""Subcategories: the built-in list, the user's own, what happens to older payments, and spending in parts."""

from collections import Counter

import pytest
from sqlalchemy import func, select

from app.calculations.payees import plain
from app.models import AccountEntries, Accounts, Categories, PayeeRules, RecurringPayments
from app.services.merchant_list import ALL, BUILT_IN, PLACES, REPLACED


@pytest.fixture
def categories(api):
    """Every category by its key."""
    return {item["key"]: item for item in api.get("/categories").json()}


def test_the_built_in_list_is_in_order():
    """Everybody edits this list, so mistakes in it have to show up here."""

    def twice(values) -> list:
        return [value for value, count in Counter(values).items() if count > 1]

    assert twice(item.key for item, _, _ in ALL) == []
    assert all(plain(name) for item, _, _ in ALL for name in (*item.merchants, *item.words))
    assert not REPLACED.keys() & PLACES.keys() and set(REPLACED.values()) <= PLACES.keys()
    for main in BUILT_IN:
        assert len(main.parts) >= 2 or main.key == "CARD_PAYMENT", main.key
        # The same shop or word may stand in two categories, but only once in each
        assert twice(plain(name) for item in (main, *main.parts) for name in item.merchants) == []
        assert twice(plain(word) for item in (main, *main.parts) for word in item.words) == []
        assert twice(part.name for part in main.parts) == []
        assert all(not part.parts for part in main.parts)


def test_everybody_gets_them_below_their_main_category(categories):
    assert len(categories) == len(ALL)
    assert categories["FOOD"]["parent_id"] is None
    assert categories["FOOD_DELIVERY"]["parent_id"] == categories["FOOD"]["id"]
    assert categories["SALARY"]["parent_id"] == categories["OTHER_INCOME"]["id"]


def test_the_list_keeps_its_order_when_something_is_added_later(api, categories, db):
    """Categories that are added to the list later stand in their place, not at the end."""
    own = api.post("/categories", json={"name": "Parties"}).json()
    db.query(Categories).where(Categories.key == "SWEETS").delete()
    db.commit()
    listed = api.get("/categories").json()
    assert [item["key"] for item in listed] == [item.key for item, _, _ in ALL] + [None]
    assert listed[-1]["id"] == own["id"]


# ---------- What was there before ----------


def public(db) -> dict[str, str]:
    """The public id of every category by its key, or by its name when the user made it."""
    return {item.key or item.name: item.public_id for item in db.scalars(select(Categories))}


@pytest.fixture
def before(user, db):
    """A user from before there were subcategories."""

    def build(*entries: tuple, rules: tuple = (), own: tuple[str, ...] = ()) -> dict[str, int]:
        names = {"FOOD": "Restaurants and food delivery", "TRANSPORT": "Transport and fuel", "TRAVEL": "Travel"}
        mains = [Categories(user_id=user.id, key=key, kind="EXPENSE", name=name) for key, name in names.items()]
        db.add_all([*mains, *(Categories(user_id=user.id, kind="EXPENSE", name=name) for name in own)])
        db.flush()
        ids = {item.key or item.name: item.id for item in db.scalars(select(Categories))}
        account = add_account_row(db, user)
        for payee, category, note in entries:
            db.add(
                AccountEntries(
                    user_id=user.id,
                    account_id=account,
                    kind="EXPENSE",
                    entry_date="2024-01-30",
                    amount=10,
                    payee=payee,
                    payee_key=plain(payee) or None,
                    note=note,
                    category_id=ids.get(category),
                )
            )
        for text, category in rules:
            values = {"kind": "EXPENSE", "match": "PAYEE", "pattern": plain(text), "label": text}
            db.add(PayeeRules(user_id=user.id, category_id=ids[category], **values))
        db.commit()
        return public(db)

    return build


def add_account_row(db, user) -> int:
    account = Accounts(user_id=user.id, type="SAVINGS", name="HDFC", opening_balance=0, opened_on="2024-01-01")
    db.add(account)
    db.flush()
    return account.id


def test_older_payments_move_into_a_subcategory_of_the_same_category(api, before):
    before(
        ("Swiggy", "FOOD", None),
        ("Ramesh", "FOOD", "dinner"),
        ("Ramesh", "FOOD", None),  # nothing says more
        ("Swiggy", "TRAVEL", None),  # the user's own choice
        ("Ramesh", None, "petrol"),  # not sorted yet, and still asked about
    )
    api.get("/categories")
    found = [(item["category_name"], item["subcategory_name"]) for item in api.get("/entries").json()["items"]][::-1]
    food = "Restaurants and food delivery"
    assert found == [(food, "Food delivery"), (food, "Eating out"), (food, None), ("Travel", None), (None, None)]


def test_totals_of_older_payments_stay_the_same(api, before):
    before(("Swiggy", "FOOD", None), ("Zomato", "FOOD", None), ("Metro", "TRANSPORT", None), ("Ramesh", None, None))
    parts = api.get("/entries/spending").json()["by_category"]  # the very first thing that is asked for
    assert [(part["name"], part["amount"], [item["name"] for item in part["parts"]]) for part in parts] == [
        ("Restaurants and food delivery", "20.00", ["Food delivery"]),
        ("Transport", "10.00", ["Metro, bus and local train"]),
        ("Without a category", "10.00", []),
    ]


def test_older_rules_become_as_exact_as_the_list(api, before):
    before(rules=(("Swiggy", "FOOD"), ("Zomato", "TRAVEL"), ("Ramesh", "FOOD")))
    rules = {
        item["text"]: (item["category_name"], item["subcategory_name"]) for item in api.get("/rules").json()["items"]
    }
    food = "Restaurants and food delivery"
    assert rules == {"Swiggy": (food, "Food delivery"), "Zomato": ("Travel", None), "Ramesh": (food, None)}


def test_a_category_the_user_had_made_is_not_doubled(api, before):
    ids = before(own=("pets", "Parties"))
    listed = api.get("/categories").json()
    [pets] = [item for item in listed if item["name"].lower() == "pets"]
    assert (pets["id"], pets["key"], pets["name"]) == (ids["pets"], "PETS", "pets")
    assert [item["name"] for item in listed if item["parent_id"] == pets["id"]] == [
        "Pet food and supplies",
        "Vet and grooming",
    ]


SCHEDULE = {"interval_count": 1, "interval_unit": "MONTH", "repeat_on": "SAME_DAY", "start_date": "2024-01-05"}


def test_the_same_name_for_expenses_and_income_becomes_one_category(api, db, user, before):
    """There were two sets once. Nothing in them gets lost, and no row is deleted."""
    before(own=("Side job",))
    account = add_account_row(db, user)

    def add(name: str, kind: str, parent_id: int | None = None, **more) -> int:
        row = Categories(user_id=user.id, kind=kind, name=name, parent_id=parent_id, **more)
        db.add(row)
        db.flush()
        return row.id

    travel = add("travel", "INCOME")
    job = add("side JOB", "INCOME", is_hidden=True)
    mine = db.scalar(select(Categories.id).where(Categories.name == "Side job"))
    twins = [add("Tips", "EXPENSE", mine), add("tips", "INCOME", job)]
    for payee, category_id in (("Refund", travel), ("Client", job), ("Guests", twins[1])):
        about = {"user_id": user.id, "category_id": category_id, "kind": "INCOME"}
        db.add(PayeeRules(match="PAYEE", pattern=plain(payee), label=payee, **about))
        db.add(AccountEntries(account_id=account, entry_date="2024-01-30", amount=10, payee=payee, **about))
        db.add(
            RecurringPayments(
                user_id=user.id, account_id=account, name=payee, amount=10, category_id=category_id, **SCHEDULE
            )
        )
    db.commit()
    rows = db.scalar(select(func.count()).select_from(Categories))

    listed = api.get("/categories").json()
    assert [item["name"] for item in listed if item["name"].lower() in ("travel", "side job", "tips")] == [
        "Travel",
        "Side job",
        "Tips",
    ]
    assert not next(item for item in listed if item["name"] == "Side job")["is_hidden"]
    expected = {"Refund": ("Travel", None), "Client": ("Side job", None), "Guests": ("Side job", "Tips")}
    for path, name in (("/entries", "payee"), ("/rules", "text")):
        items = api.get(path).json()["items"]
        assert {item[name]: (item["category_name"], item["subcategory_name"]) for item in items} == expected
    db.expire_all()
    ids = {item.id: item.name for item in db.scalars(select(Categories)) if not (item.key or "").startswith("~")}
    assert sorted(ids[item.category_id] for item in db.scalars(select(RecurringPayments))) == [
        "Side job",
        "Tips",
        "Travel",
    ]
    assert db.scalar(select(func.count()).select_from(Categories)) > rows
    assert api.get("/categories").json() == listed  # and it happens only once


def test_choosing_only_the_main_category_is_respected(api, categories, add_account, add_entry):
    """Older payments are moved once. After that the user knows best."""
    food = categories["FOOD"]["id"]
    entry = add_entry(add_account(), payee="Swiggy", category_id=food, remember="ALWAYS")
    api.get("/categories")
    assert (entry["category_id"], entry["subcategory_name"]) == (food, None)
    assert api.get("/entries").json()["items"][0]["category_id"] == food
    assert api.get("/categories/suggestion?payee=Swiggy").json() == {
        "category_id": food,
        "reason": "REMEMBERED",
        "options": [],
    }


# ---------- When the list changes ----------

# Part of the list from before 23 December 2026: the key, its main category and its name
OLD = (
    ("FOOD", None, "Restaurants and food delivery"),
    ("BARS", "FOOD", "Bars and alcohol"),
    ("GROCERIES", None, "Groceries"),
    ("DAIRY", "GROCERIES", "Milk and dairy"),
    ("TRANSPORT", None, "Transport and fuel"),
    ("FUEL", "TRANSPORT", "Fuel and charging"),
    ("CABS", "TRANSPORT", "Rides"),  # renamed by the user
    ("BILLS", None, "Bills and recharges"),
    ("ELECTRICITY", "BILLS", "Electricity"),
    ("SALARY", None, "Salary"),
    ("BONUS", "SALARY", "Bonus and incentives"),
    ("OTHER_INCOME", None, "Other income"),
    ("SOLD", "OTHER_INCOME", "Things sold"),
)
INCOME_KEYS = ("SALARY", "BONUS", "OTHER_INCOME", "SOLD")


@pytest.fixture
def old_list(user, db):
    """A user with the older list, one payment and one rule in each category, and one of their own in two of them."""
    ids: dict[str, int] = {}
    account = add_account_row(db, user)
    for key, parent, name in (*OLD, ("OWN_FOOD", "GROCERIES", "Organic box"), ("OWN_PAY", "SALARY", "Overtime")):
        is_own = key.startswith("OWN")
        kind = "INCOME" if key in (*INCOME_KEYS, "OWN_PAY") else "EXPENSE"
        row = Categories(user_id=user.id, key=None if is_own else key, kind=kind, name=name, parent_id=ids.get(parent))
        db.add(row)
        db.flush()
        ids[key] = row.id
        about = {"user_id": user.id, "kind": kind, "category_id": row.id}
        db.add(
            AccountEntries(account_id=account, entry_date="2024-01-30", amount=10, payee=key, payee_key=key, **about)
        )
        db.add(PayeeRules(match="PAYEE", pattern=plain(key), label=key, **about))
    db.commit()
    return {**public(db), "OWN_FOOD": public(db)["Organic box"], "OWN_PAY": public(db)["Overtime"]}


def test_payments_and_rules_follow_a_changed_list(api, old_list):
    api.get("/categories")
    expected = {
        "FOOD": ("Restaurants and food delivery", None),
        "BARS": ("Bar and cafe", "Bar"),
        "GROCERIES": ("Home", "Groceries"),
        "DAIRY": ("Home", "Groceries"),
        "TRANSPORT": ("Transport", None),
        "FUEL": ("Vehicle", "Fuel"),
        "CABS": ("Transport", "Rides"),
        "BILLS": ("Bills and recharges", None),
        "ELECTRICITY": ("Home", "Energy and utilities"),
        "SALARY": ("Income", "Wage and invoices"),
        "BONUS": ("Income", "Wage and invoices"),
        "OTHER_INCOME": ("Income", None),
        "SOLD": ("Income", "Sale"),
        "OWN_FOOD": ("Home", "Organic box"),
        "OWN_PAY": ("Income", "Overtime"),
    }
    for path, name in (("/entries", "payee"), ("/rules", "text")):
        items = api.get(path).json()["items"]
        assert {item[name]: (item["category_name"], item["subcategory_name"]) for item in items} == expected


def test_a_changed_list_removes_no_rows_and_shows_none_twice(api, db, old_list):
    listed = api.get("/categories").json()
    assert set(old_list.values()) <= set(db.scalars(select(Categories.public_id)))
    assert [item["key"] for item in listed if item["key"]] == [item.key for item, _, _ in ALL]
    mains = {item["id"] for item in listed if item["parent_id"] is None}
    assert {item["parent_id"] for item in listed} - {None} <= mains  # two levels
    assert api.get("/categories").json() == listed  # and it happens only once


def test_an_older_version_of_the_app_does_no_harm(api, db, user, old_list):
    """It adds back what it misses, and the next look tidies that up again."""
    listed = api.get("/categories").json()
    groceries = db.scalar(select(Categories.id).where(Categories.public_id == old_list["GROCERIES"]))
    db.add(Categories(user_id=user.id, key="DAIRY", kind="EXPENSE", name="Milk", parent_id=groceries))
    db.commit()
    assert api.get("/categories").json() == listed


def test_a_line_that_is_gone_can_not_be_chosen_any_more(api, old_list):
    account = api.get("/accounts").json()[0]["id"]
    entry = {"kind": "EXPENSE", "account_id": account, "amount": "5", "entry_date": "2024-01-31"}
    api.get("/categories")
    assert api.post("/entries", json={**entry, "category_id": old_list["DAIRY"]}).status_code == 404
    assert api.post("/entries", json={**entry, "category_id": old_list["GROCERIES"]}).status_code == 201


def test_a_name_the_user_chose_is_kept_and_can_be_given_again(api, categories):
    """An old name is only replaced while the list changes."""
    fuel = categories["FUEL"]["id"]
    api.patch(f"/categories/{fuel}", json={"name": "Fuel and charging"})
    assert next(item["name"] for item in api.get("/categories").json() if item["id"] == fuel) == "Fuel and charging"


# ---------- More than one fits ----------


@pytest.fixture
def suggest(api):
    def ask(payee: str, **more) -> dict:
        return api.get("/categories/suggestion", params={"payee": payee, **more}).json()

    return ask


@pytest.mark.parametrize(
    ("payee", "keys"),
    [
        ("Uber", ["CABS", "PARTY_CABS"]),
        ("cigarettes", ["TOBACCO", "PARTY_CIGARETTES"]),
        ("beer", ["ALCOHOL", "PARTY_ALCOHOL"]),
        ("Apollo Pharmacy", ["DRUGSTORE", "MEDICINES"]),
        ("gifts", ["SHOPPING_GIFTS", "GIFT"]),
        ("Nykaa", ["HEALTH_BEAUTY", "COSMETICS"]),
    ],
)
def test_a_payee_that_fits_several_categories_gets_the_first_and_shows_all(categories, suggest, payee, keys):
    ids = [categories[key]["id"] for key in keys]
    found = suggest(payee)
    assert (found["category_id"], found["options"]) == (ids[0], ids)


def test_the_payment_can_say_which_one_it_is(categories, suggest):
    assert suggest("Uber", note="to the party")["category_id"] == categories["PARTY_CABS"]["id"]
    assert suggest("birthday cab")["category_id"] == categories["PARTY"]["id"]
    assert suggest("cigarettes", note="for the party")["category_id"] == categories["PARTY_CIGARETTES"]["id"]
    assert suggest("Uber", note="to the office")["category_id"] == categories["CABS"]["id"]


def test_party_and_transport_both_have_a_cab(categories):
    """Asked for by the user: the same subcategory in two categories."""
    inside = {
        main: {item["name"] for item in categories.values() if item["parent_id"] == categories[main]["id"]}
        for main in ("PARTY", "TRANSPORT")
    }
    assert {"Alcohol", "Cigarettes", "Cab", "Bar"} <= inside["PARTY"]
    assert "Cab" in inside["TRANSPORT"]


def test_an_answer_ends_the_question_and_ask_each_time_keeps_the_choices(categories, suggest, add_account, add_entry):
    hdfc, cab = add_account(), categories["CABS"]["id"]
    options = [cab, categories["PARTY_CABS"]["id"]]
    add_entry(hdfc, payee="Uber", category_id=cab, remember="ASK")
    assert suggest("Uber") == {"category_id": None, "reason": "ASK", "options": options}
    add_entry(hdfc, payee="Uber", category_id=cab, remember="ALWAYS")
    assert suggest("Uber") == {"category_id": cab, "reason": "REMEMBERED", "options": []}


def test_a_hidden_category_is_no_choice(api, categories, suggest):
    api.patch(f"/categories/{categories['PARTY']['id']}", json={"is_hidden": True})
    assert (suggest("Uber")["category_id"], suggest("Uber")["reason"]) == (categories["CABS"]["id"], "MERCHANT")


def test_the_users_own_subcategory_with_the_same_name_is_a_choice_too(api, categories, suggest):
    work = api.post("/categories", json={"name": "Goa trip"}).json()["id"]
    own = api.post("/categories", json={"name": "Fuel", "parent_id": work}).json()["id"]
    assert suggest("Indian Oil")["options"] == [categories["FUEL"]["id"], own]
    assert suggest("Indian Oil", note="Goa trip")["category_id"] == own


def test_a_list_offers_what_fits_a_payment_without_a_category(api, categories, add_account, add_entry):
    hdfc = add_account()
    for payee in ("Ramesh", "Swiggy"):
        add_entry(hdfc, payee=payee)
    for payee in ("Uber", "Zomato"):
        add_entry(hdfc, payee=payee, category_id=None)
    options = {item["payee"]: item["category_options"] for item in api.get("/entries").json()["items"]}
    assert options == {
        "Uber": [categories["CABS"]["id"], categories["PARTY_CABS"]["id"]],
        "Ramesh": [],
        "Swiggy": [],
        "Zomato": [categories["FOOD_DELIVERY"]["id"]],
    }


# ---------- The user's own ----------


def test_a_subcategory_can_be_added_renamed_and_used(api, categories, add_account, add_entry):
    food = categories["FOOD"]["id"]
    added = api.post("/categories", json={"name": "Office canteen", "parent_id": food}).json()
    assert (added["parent_id"], added["key"]) == (food, None)
    assert api.patch(f"/categories/{added['id']}", json={"name": "Canteen"}).json()["name"] == "Canteen"
    entry = add_entry(add_account(), payee="Sodexo", category_id=added["id"], remember="ALWAYS")
    assert (entry["category_name"], entry["subcategory_name"]) == ("Restaurants and food delivery", "Canteen")
    [rule] = api.get("/rules?q=canteen").json()["items"]
    assert (rule["category_name"], rule["subcategory_name"]) == ("Restaurants and food delivery", "Canteen")


def test_what_a_subcategory_can_be(api, other_api, categories):
    food, delivery = categories["FOOD"]["id"], categories["FOOD_DELIVERY"]["id"]

    def add(client=api, **details):
        return client.post("/categories", json={"name": "Canteen", **details})

    assert add(parent_id=delivery).status_code == 422  # only two levels
    assert add(client=other_api, parent_id=food).status_code == 404
    assert add(parent_id=food, name="food DELIVERY").status_code == 409
    assert add(parent_id=categories["OTHER"]["id"], name="Food delivery").status_code == 201  # another main category
    assert api.patch(f"/categories/{delivery}", json={"name": "Eating out"}).status_code == 409


def test_hidden_ones_are_not_suggested(api, categories):
    def suggested() -> int | None:
        return api.get("/categories/suggestion?payee=Swiggy").json()["category_id"]

    assert suggested() == categories["FOOD_DELIVERY"]["id"]
    api.patch(f"/categories/{categories['FOOD_DELIVERY']['id']}", json={"is_hidden": True})
    assert suggested() == categories["FOOD"]["id"]
    api.patch(f"/categories/{categories['FOOD']['id']}", json={"is_hidden": True})
    assert suggested() is None


# ---------- Finding and adding up ----------


def test_a_main_category_finds_everything_in_it(api, categories, add_account, add_entry):
    hdfc = add_account()
    add_entry(hdfc, "1", payee="Swiggy")
    add_entry(hdfc, "2", payee="Haldiram's")
    add_entry(hdfc, "3", payee="Ramesh", category_id=categories["FOOD"]["id"])
    add_entry(hdfc, "4", payee="Metro")

    def found(**query) -> list[int]:
        return [int(float(item["amount"])) for item in api.get("/entries", params=query).json()["items"]]

    assert found(category_id=categories["FOOD"]["id"]) == [3, 2, 1]
    assert found(category_id=categories["EATING_OUT"]["id"]) == [2]
    assert found(q="restaurants") == [3, 2, 1]
    assert found(q="eating") == [2]


def test_spending_in_parts_for_each_account(api, categories, add_account, add_entry):
    hdfc, icici = add_account(), add_account("ICICI")
    add_entry(hdfc, "300", payee="Swiggy")
    add_entry(hdfc, "100", payee="Biryani House", entry_date="2023-12-10")
    add_entry(hdfc, "100", payee="Ramesh", category_id=categories["FOOD"]["id"])
    add_entry(hdfc, "400", payee="Amazon")
    add_entry(icici, "150", payee="Zomato")
    add_entry(icici, "50", payee="Suresh")

    def tree(parts) -> list:
        return [(part["name"], part["amount"], round(part["share"], 2), tree(part["parts"])) for part in parts]

    report = api.get("/entries/spending").json()
    food = "Restaurants and food delivery"
    assert tree(report["by_category"]) == [
        (
            food,
            "550.00",
            0.55,
            [
                ("Food delivery", "450.00", 0.82, []),
                ("No subcategory", "100.00", 0.18, []),
                ("Eating out", "0.00", 0, []),
            ],
        ),
        ("Shopping", "400.00", 0.4, []),
        ("Without a category", "50.00", 0.05, []),
    ]
    assert tree(report["by_account"])[1] == (
        "ICICI",
        "200.00",
        0.2,
        [(food, "150.00", 0.75, [("Food delivery", "150.00", 1, [])]), ("Without a category", "50.00", 0.25, [])],
    )
    [part] = [part for part in report["by_category"] if part["name"] == food]
    assert part["ref"] == categories["FOOD"]["id"]
    assert [item["ref"] for item in part["parts"]] == [
        categories["FOOD_DELIVERY"]["id"],
        None,
        categories["EATING_OUT"]["id"],
    ]
    # Every level adds up to the one above it
    for main in report["by_category"]:
        if main["parts"]:
            assert sum(float(item["amount"]) for item in main["parts"]) == float(main["amount"])
