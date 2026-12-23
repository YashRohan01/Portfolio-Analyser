"""Choosing a username, the Bloom filter behind it, and finding somebody by it."""

import re

import pytest
from sqlalchemy import text

from app.calculations.bloom_filter import BloomFilter
from app.core.errors import Conflict
from app.db.session import SessionLocal
from app.models import Users
from app.services import user_service, username_service
from tests.conftest import BACKEND

TAKEN = "Somebody already has this username. Try another one"


def choose(api, username):
    return api.put("/users/me/username", json={"username": username})


def check(api, username):
    return api.get("/users/me/username/check", params={"username": username}).json()


# ---------- The filter ----------


def test_the_filter_never_forgets_a_word_and_rarely_makes_one_up():
    known = BloomFilter(capacity=2000, error_rate=0.01)
    for number in range(2000):
        known.add(f"user{number}")
    assert all(f"user{number}" in known for number in range(2000))
    mistaken = sum(f"other{number}" in known for number in range(10_000))
    assert mistaken < 200  # 100 are expected


def test_an_empty_filter_knows_nothing():
    assert "asha" not in BloomFilter(10)


# ---------- Choosing ----------


def test_a_new_user_has_none_and_chooses_one(api, user):
    assert api.get("/users/me").json()["username"] is None
    response = choose(api, "  Asha_S ")
    assert (response.status_code, response.json()["username"]) == (200, "asha_s")
    assert api.get("/users/me").json()["username"] == "asha_s"


def test_a_username_is_chosen_only_once(api):
    choose(api, "asha")
    response = choose(api, "asha2")
    assert (response.status_code, response.json()["detail"]) == (409, "You already have a username")
    assert api.get("/users/me").json()["username"] == "asha"


def test_nobody_gets_a_username_that_is_taken_whatever_its_case(api, other_api):
    choose(api, "asha")
    assert check(other_api, "ASHA") == {"username": "asha", "problem": TAKEN}
    response = choose(other_api, "Asha")
    assert (response.status_code, response.json()["detail"]) == (409, TAKEN)
    assert check(other_api, "asha2")["problem"] is None


@pytest.mark.parametrize(
    ("name", "problem"),
    [
        ("ab", "at least 3"),
        ("a" * 31, "at most 30"),
        ("1asha", "Start with a letter"),
        ("_asha", "Start with a letter"),
        ("éclair", "Start with a letter"),
        ("asha s", "Use only letters"),
        ("asha/../x", "Use only letters"),
        ("asha@home", "Use only letters"),
        ("ashа", "Use only letters"),  # the last letter is Cyrillic
        ("admin", "Kosh uses this word"),
        ("Spending", "Kosh uses this word"),
        ("kosh", "Kosh uses this word"),
        ("kosha", "Kosh uses this word"),  # its name until version 5
    ],
)
def test_names_that_can_not_be_an_address_are_refused(api, name, problem):
    assert problem in check(api, name)["problem"]
    response = choose(api, name)
    assert response.status_code == 422
    assert problem in response.json()["detail"]


def test_every_page_of_the_app_is_a_reserved_word():
    """Otherwise somebody could have a username that hides a page."""
    source = (BACKEND.parent / "frontend/src/auth/addresses.ts").read_text()
    lists = re.findall(r"(?:OUTSIDE|PAGES) = \[(.*?)\]", source, re.DOTALL)
    pages = re.findall(r'"([\w-]+)"', " ".join(lists))
    assert len(pages) > 15
    assert {*pages, "login", "register", "api", "static"} <= username_service.RESERVED


# ---------- The database has the last word ----------


def test_a_name_the_filter_missed_is_still_refused(api, db, make_user):
    """As if another server gave it away after this one filled its filter."""
    assert check(api, "ravi")["problem"] is None
    make_user("ravi@example.com", username="ravi")
    assert check(api, "ravi")["problem"] is None  # the filter doesn't know yet
    response = choose(api, "ravi")
    assert (response.status_code, response.json()["detail"]) == (409, TAKEN)
    assert check(api, "ravi")["problem"] == TAKEN  # now it does


def test_a_name_the_filter_takes_for_a_known_one_is_looked_up(api, monkeypatch):
    monkeypatch.setattr(username_service.known, "has", lambda db, name: True)
    assert check(api, "asha")["problem"] is None
    assert choose(api, "asha").status_code == 200


def test_a_free_name_needs_no_look_in_the_database(db, user, monkeypatch):
    username_service.is_taken(db, "first")  # fills the filter
    monkeypatch.setattr(db, "scalar", lambda query: pytest.fail("looked in the database"))
    assert not username_service.is_taken(db, "asha")


def test_two_requests_of_one_user_choose_one_name(user):
    with SessionLocal() as first, SessionLocal() as second:
        mine, also_mine = first.get(Users, user.id), second.get(Users, user.id)
        username_service.choose(first, mine, "asha")
        with pytest.raises(Conflict):
            username_service.choose(second, also_mine, "asha2")
    with SessionLocal() as session:
        assert session.get(Users, user.id).username == "asha"


def test_the_filter_is_filled_again_when_it_is_full(db, make_user, monkeypatch):
    monkeypatch.setattr(username_service, "SMALLEST_FILTER", 2)
    for name in ("one", "two", "three", "four"):
        make_user(f"{name}@example.com", username=name)
        username_service.known.add(name)
        assert username_service.is_taken(db, name)
    assert not username_service.is_taken(db, "five")


def test_checking_names_is_limited(api):
    answers = [
        api.get("/users/me/username/check", params={"username": f"name{number}"}).status_code for number in range(31)
    ]
    assert answers == [200] * 30 + [429]


# ---------- Finding somebody ----------


@pytest.mark.parametrize("words", ["asha_s", " ASHA_S ", "asha@example.com", "Asha@Example.com"])
def test_somebody_is_found_by_the_whole_username_or_email(db, make_user, words):
    asha = make_user(username="asha_s")
    assert user_service.find_by_username_or_email(db, words).id == asha.id


@pytest.mark.parametrize("words", ["", "asha", "asha%", "asha_", "%", "asha@example", "' OR '1'='1"])
def test_part_of_a_name_finds_nobody(db, make_user, words):
    make_user(username="asha_s")
    make_user("ravi@example.com")  # has none yet
    assert user_service.find_by_username_or_email(db, words) is None


def test_the_database_itself_refuses_names_that_break_addresses(db, user):
    with pytest.raises(Exception, match="ck_users_username"):
        db.execute(text("UPDATE users SET username = 'Asha/..'"))
