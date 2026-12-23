"""Subcategories: the built-in list, the user's own, what happens to older payments, and spending in parts."""

from collections import Counter

import pytest
from sqlalchemy import select

from app.calculations.payees import plain
from app.models import AccountEntries, Accounts, Categories, PayeeRules
from app.services.merchant_list import ALL, BUILT_IN


@pytest.fixture
def categories(api):
    """Every category by its key."""
    return {item["key"]: item for item in api.get("/categories").json()}


def test_the_built_in_list_is_in_order():
    """Everybody edits this list, so mistakes in it have to show up here."""

    def twice(values) -> list:
        return [value for value, count in Counter(values).items() if count > 1]

    assert twice(item.key for item, _, _ in ALL) == []
    assert twice(plain(name) for item, _, _ in ALL for name in item.merchants) == []
    assert twice((kind, plain(word)) for item, kind, _ in ALL for word in item.words) == []
    assert all(plain(name) for item, _, _ in ALL for name in (*item.merchants, *item.words))
    for main in BUILT_IN:
        assert len(main.parts) >= 2, main.key
        assert twice(part.name for part in main.parts) == []
        assert all(not part.parts for part in main.parts)


def test_everybody_gets_them_below_their_main_category(categories):
    assert len(categories) == len(ALL)
    assert categories["FOOD"]["parent_id"] is None
    assert categories["FOOD_DELIVERY"]["parent_id"] == categories["FOOD"]["id"]
    assert (categories["DIVIDEND"]["kind"], categories["DIVIDEND"]["parent_id"]) == (
        "INCOME",
        categories["INTEREST"]["id"],
    )


def test_the_list_keeps_its_order_when_something_is_added_later(api, categories, db):
    """Categories that are added to the list later stand in their place, not at the end."""
    own = api.post("/categories", json={"name": "Parties"}).json()
    db.query(Categories).where(Categories.key == "SWEETS").delete()
    db.commit()
    listed = api.get("/categories").json()
    assert [item["key"] for item in listed] == [item.key for item, _, _ in ALL] + [None]
    assert listed[-1]["id"] == own["id"]


# ---------- What was there before ----------


@pytest.fixture
def before(user, db):
    """A user from before there were subcategories."""

    def build(*entries: tuple, rules: tuple = (), own: tuple[str, ...] = ()) -> dict[str, int]:
        mains = [Categories(user_id=user.id, key=item.key, kind=item.kind, name=item.name) for item in BUILT_IN[:12]]
        mains = [item for item in mains if item.key not in ("PERSONAL_CARE", "FAMILY", "PETS")]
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
        return ids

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
    before(("Swiggy", "FOOD", None), ("Zomato", "FOOD", None), ("Uber", "TRANSPORT", None), ("Ramesh", None, None))
    parts = api.get("/entries/spending").json()["by_category"]  # the very first thing that is asked for
    assert [(part["name"], part["amount"], [item["name"] for item in part["parts"]]) for part in parts] == [
        ("Restaurants and food delivery", "20.00", ["Food delivery"]),
        ("Transport and fuel", "10.00", ["Cabs, autos and bike taxis"]),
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


def test_choosing_only_the_main_category_is_respected(api, categories, add_account, add_entry):
    """Older payments are moved once. After that the user knows best."""
    food = categories["FOOD"]["id"]
    entry = add_entry(add_account(), payee="Swiggy", category_id=food, remember="ALWAYS")
    api.get("/categories")
    assert (entry["category_id"], entry["subcategory_name"]) == (food, None)
    assert api.get("/entries").json()["items"][0]["category_id"] == food
    assert api.get("/categories/suggestion?payee=Swiggy").json() == {"category_id": food, "reason": "REMEMBERED"}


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
    assert add(parent_id=food, kind="INCOME").status_code == 422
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
    add_entry(hdfc, "2", payee="Starbucks")
    add_entry(hdfc, "3", payee="Ramesh", category_id=categories["FOOD"]["id"])
    add_entry(hdfc, "4", payee="Uber")

    def found(**query) -> list[int]:
        return [int(float(item["amount"])) for item in api.get("/entries", params=query).json()["items"]]

    assert found(category_id=categories["FOOD"]["id"]) == [3, 2, 1]
    assert found(category_id=categories["CAFES"]["id"]) == [2]
    assert found(q="restaurants") == [3, 2, 1]
    assert found(q="cafes") == [2]


def test_spending_in_parts_for_each_account(api, categories, add_account, add_entry):
    hdfc, icici = add_account(), add_account("ICICI")
    add_entry(hdfc, "300", payee="Swiggy")
    add_entry(hdfc, "100", payee="Starbucks", entry_date="2023-12-10")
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
                ("Cafes, tea and snacks", "0.00", 0, []),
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
        categories["CAFES"]["id"],
    ]
    # Every level adds up to the one above it
    for main in report["by_category"]:
        if main["parts"]:
            assert sum(float(item["amount"]) for item in main["parts"]) == float(main["amount"])
