"""Starting a family, inviting people, and who may do what."""

from datetime import timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from app.core.errors import SourceUnavailable
from app.main import app
from app.models import Families, FamilyInvites, FamilyMembers
from app.services import email_service, family_invite_service
from tests.conftest import PASSWORD, auth_headers


@pytest.fixture
def outbox(monkeypatch):
    """Every email that would have been sent."""
    sent = []

    def keep(to, inviter, family, link, days):
        sent.append({"to": to, "inviter": inviter, "family": family, "link": link, "token": link.split("#")[1]})

    monkeypatch.setattr(email_service, "send_family_invite", keep)
    return sent


@pytest.fixture
def person(make_user):
    """Somebody else on Kosha, with their own login."""

    def make(name: str, **fields) -> TestClient:
        user = make_user(f"{name}@example.com", first_name=name.title(), username=name, **fields)
        client = TestClient(app, headers=auth_headers(user))
        client.user = user
        return client

    return make


@pytest.fixture
def ravi(person):
    return person("ravi")


@pytest.fixture
def family(api):
    response = api.post("/family", json={"name": "Sharma"})
    assert response.status_code == 201, response.text
    return response.json()["family"]


def join(owner, guest, outbox) -> None:
    assert owner.post("/family/invites", json={"who": guest.user.username}).status_code == 201
    assert guest.post("/family/invites/accept", json={"token": outbox[-1]["token"]}).status_code == 204


def names(client) -> list[str]:
    return [member["name"] for member in client.get("/family").json()["family"]["members"]]


# ---------- Starting ----------


def test_nobody_is_in_a_family_at_first(api):
    assert api.get("/family").json() == {"family": None, "invites_waiting": 0, "email_ready": False}
    assert api.get("/family/holdings").status_code == 404


def test_whoever_starts_a_family_runs_it(api, family):
    assert (family["name"], family["is_owner"]) == ("Sharma", True)
    [member] = family["members"]
    assert (member["name"], member["role"], member["is_you"]) == ("Asha", "OWNER", True)
    assert api.post("/family", json={"name": "Second"}).status_code == 409


@pytest.mark.parametrize("name", ["", "   ", "\n", "x" * 61])
def test_a_family_needs_a_sensible_name(api, name):
    assert api.post("/family", json={"name": name}).status_code == 422


def test_rename(api, family):
    assert api.patch("/family", json={"name": "  The   Sharmas "}).json()["family"]["name"] == "The Sharmas"


# ---------- Finding and inviting ----------


@pytest.mark.parametrize("who", ["ravi", " RAVI ", "ravi@example.com", "Ravi@Example.com"])
def test_an_exact_username_or_email_finds_one_person(api, family, ravi, outbox, who):
    found = api.post("/family/people/search", json={"who": who})
    assert found.json() == {"name": "Ravi", "who": who.strip().lower()}
    assert api.post("/family/invites", json={"who": who}).status_code == 201
    assert [email["to"] for email in outbox] == ["ravi@example.com"]


@pytest.mark.parametrize("who", ["rav", "ravi%", "r_vi", "example.com", "nobody@example.com", "' OR 1=1 --"])
def test_anything_else_finds_nobody_and_sends_nothing(api, family, ravi, outbox, db, who):
    for path in ("/family/people/search", "/family/invites"):
        response = api.post(path, json={"who": who})
        assert response.status_code == 404
        assert "Nobody on Kosha" in response.json()["detail"]
    assert not outbox
    assert db.scalars(select(FamilyInvites)).all() == []


def test_a_disabled_account_looks_as_if_it_does_not_exist(api, family, person, outbox):
    person("gone", is_active=False)
    unknown = api.post("/family/invites", json={"who": "unknown"})
    disabled = api.post("/family/invites", json={"who": "gone"})
    assert (disabled.status_code, disabled.json()) == (unknown.status_code, unknown.json())


def test_you_cannot_invite_yourself(api, family, user):
    assert api.post("/family/invites", json={"who": user.email}).status_code == 422


def test_searching_for_people_is_limited(api, family):
    codes = [api.post("/family/people/search", json={"who": f"guess{n}"}).status_code for n in range(21)]
    assert codes == [404] * 20 + [429]
    assert api.post("/family/invites", json={"who": "guess"}).status_code == 429  # it tells just as much


def test_one_person_is_not_flooded_with_emails(api, family, ravi, outbox):
    invite = api.post("/family/invites", json={"who": "ravi"}).json()
    codes = [api.post(f"/family/invites/{invite['id']}/send").status_code for _ in range(5)]
    assert codes == [200] * 4 + [429]
    assert len(outbox) == 5


def test_nobody_outside_a_family_can_search(api, ravi):
    assert api.post("/family/people/search", json={"who": "ravi"}).status_code == 404
    assert "not in a family" in api.post("/family/people/search", json={"who": "ravi"}).json()["detail"]


def test_an_open_invite_shows_only_what_was_typed(api, family, ravi, outbox):
    api.post("/family/invites", json={"who": "ravi"})
    answer = api.get("/family")
    [invite] = answer.json()["family"]["invites"]
    assert (invite["who"], invite["is_emailed"], invite["is_expired"]) == ("ravi", True, False)
    assert "ravi@example.com" not in answer.text
    assert outbox[0]["token"] not in answer.text


def test_the_same_person_is_invited_once(api, family, ravi, outbox):
    api.post("/family/invites", json={"who": "ravi"})
    assert api.post("/family/invites", json={"who": "ravi@example.com"}).status_code == 409
    assert len(outbox) == 1


def test_a_family_has_room_for_ten(api, family, person, outbox, monkeypatch):
    monkeypatch.setattr(family_invite_service, "MOST_PEOPLE", 2)
    person("one"), person("two")
    assert api.post("/family/invites", json={"who": "one"}).status_code == 201
    assert api.post("/family/invites", json={"who": "two"}).status_code == 409


def test_an_invite_is_kept_when_its_email_fails(api, family, ravi, monkeypatch):
    def fail(*_):
        raise SourceUnavailable("The email could not be sent.")

    monkeypatch.setattr(email_service, "send_family_invite", fail)
    invite = api.post("/family/invites", json={"who": "ravi"}).json()
    assert invite["is_emailed"] is False
    monkeypatch.setattr(email_service, "send_family_invite", lambda *_: None)
    assert api.post(f"/family/invites/{invite['id']}/send").json()["is_emailed"] is True


# ---------- Answering ----------


def test_nothing_is_shared_until_the_invite_is_accepted(api, family, ravi, outbox):
    api.post("/family/invites", json={"who": "ravi"})
    assert names(api) == ["Asha"]
    waiting = ravi.get("/family")
    assert (waiting.json()["family"], waiting.json()["invites_waiting"]) == (None, 1)
    assert "Asha" not in waiting.text and "Sharma" not in waiting.text  # the account may not be who it says it is
    assert ravi.get("/family/summary").status_code == 404


def test_accepting(api, family, ravi, outbox):
    api.post("/family/invites", json={"who": "ravi"})
    token = {"token": outbox[0]["token"]}
    view = ravi.post("/family/invites/view", json=token).json()
    assert (view["family_name"], view["invited_by"], view["members"]) == ("Sharma", "Asha", ["Asha"])
    assert view["leaves_first"] is None
    assert ravi.post("/family/invites/accept", json=token).status_code == 204
    assert names(api) == names(ravi) == ["Asha", "Ravi"]
    theirs = ravi.get("/family").json()
    assert (theirs["family"]["is_owner"], theirs["family"]["invites"], theirs["invites_waiting"]) == (False, [], 0)
    assert ravi.post("/family/invites/accept", json=token).status_code == 409


def test_the_link_only_works_for_the_invited_account(api, family, ravi, person, outbox, client):
    api.post("/family/invites", json={"who": "ravi"})
    token = {"token": outbox[0]["token"]}
    stranger = person("eve")
    for what in ("view", "accept", "decline"):
        response = stranger.post(f"/family/invites/{what}", json=token)
        assert response.status_code == 403
        assert "Asha" not in response.text and "ravi" not in response.text
        assert client.post(f"/family/invites/{what}", json=token).status_code == 401
    assert names(api) == ["Asha"]


def test_the_id_of_an_invite_does_not_accept_it(api, family, ravi, outbox, db):
    invite = api.post("/family/invites", json={"who": "ravi"}).json()
    stored = db.scalar(select(FamilyInvites.token_hash))
    for guess in (invite["id"], stored, "x"):
        assert ravi.post("/family/invites/accept", json={"token": guess}).status_code == 404


def test_declining(api, family, ravi, outbox):
    api.post("/family/invites", json={"who": "ravi"})
    token = {"token": outbox[0]["token"]}
    assert ravi.post("/family/invites/decline", json=token).status_code == 204
    assert ravi.post("/family/invites/accept", json=token).status_code == 404
    assert api.get("/family").json()["family"]["invites"] == []


def test_a_cancelled_invite_stops_working(api, family, ravi, outbox):
    invite = api.post("/family/invites", json={"who": "ravi"}).json()
    assert api.delete(f"/family/invites/{invite['id']}").status_code == 204
    assert ravi.post("/family/invites/accept", json={"token": outbox[0]["token"]}).status_code == 404
    assert api.delete(f"/family/invites/{invite['id']}").status_code == 404


def test_an_invite_ends_after_a_week_and_can_be_sent_again(api, family, ravi, outbox, db):
    invite = api.post("/family/invites", json={"who": "ravi"}).json()
    db.execute(update(FamilyInvites).values(expires_at=FamilyInvites.expires_at - timedelta(days=7)))
    db.commit()
    assert ravi.post("/family/invites/accept", json={"token": outbox[0]["token"]}).status_code == 404
    assert api.get("/family").json()["family"]["invites"][0]["is_expired"] is True
    api.post(f"/family/invites/{invite['id']}/send")
    assert ravi.post("/family/invites/accept", json={"token": outbox[0]["token"]}).status_code == 404  # the old link
    assert ravi.post("/family/invites/accept", json={"token": outbox[1]["token"]}).status_code == 204


def test_one_family_at_a_time(api, family, ravi, outbox):
    ravi.post("/family", json={"name": "Vermas"})
    api.post("/family/invites", json={"who": "ravi"})
    token = {"token": outbox[0]["token"]}
    assert ravi.post("/family/invites/view", json=token).json()["leaves_first"] == "Vermas"
    assert ravi.post("/family/invites/accept", json=token).status_code == 409
    mine = ravi.get("/family").json()["family"]["members"][0]["id"]
    assert ravi.delete(f"/family/members/{mine}").status_code == 204
    assert ravi.post("/family/invites/accept", json=token).status_code == 204


# ---------- Who may do what ----------


def test_only_the_owner_changes_the_family(api, family, ravi, person, outbox):
    person("meera")
    join(api, ravi, outbox)
    invite = api.post("/family/invites", json={"who": "meera"}).json()
    owner = next(item["id"] for item in ravi.get("/family").json()["family"]["members"] if item["role"] == "OWNER")
    for method, path, body in [
        ("PATCH", "/family", {"name": "Mine"}),
        ("POST", "/family/people/search", {"who": "meera"}),
        ("POST", "/family/invites", {"who": "meera"}),
        ("POST", f"/family/invites/{invite['id']}/send", None),
        ("DELETE", f"/family/invites/{invite['id']}", None),
        ("DELETE", f"/family/members/{owner}", None),
    ]:
        assert ravi.request(method, path, json=body).status_code == 403, path


def test_another_family_is_out_of_reach(api, family, ravi, person, outbox):
    eve = person("eve")
    eve.post("/family", json={"name": "Others"})
    join(api, ravi, outbox)
    invited = person("meera") and api.post("/family/invites", json={"who": "meera"}).json()
    member = api.get("/family").json()["family"]["members"][1]["id"]
    assert eve.delete(f"/family/members/{member}").status_code == 404
    assert eve.delete(f"/family/invites/{invited['id']}").status_code == 404
    assert eve.post(f"/family/invites/{invited['id']}/send").status_code == 404
    assert eve.get("/family/holdings", params={"member": member}).status_code == 404
    assert names(api) == ["Asha", "Ravi"]


def test_the_owner_takes_somebody_out(api, family, ravi, outbox):
    join(api, ravi, outbox)
    member = api.get("/family").json()["family"]["members"][1]["id"]
    assert api.delete(f"/family/members/{member}").status_code == 204
    assert names(api) == ["Asha"]
    assert ravi.get("/family/summary").status_code == 404


def test_when_the_owner_leaves_the_longest_member_takes_over(api, family, ravi, person, outbox):
    meera = person("meera")
    join(api, ravi, outbox)
    join(api, meera, outbox)
    api.delete(f"/family/members/{family['members'][0]['id']}")
    assert api.get("/family").json()["family"] is None
    assert ravi.get("/family").json()["family"]["is_owner"] is True
    assert meera.get("/family").json()["family"]["is_owner"] is False


def test_a_family_ends_with_its_last_member(api, family, ravi, outbox, db):
    api.post("/family/invites", json={"who": "ravi"})
    api.delete(f"/family/members/{family['members'][0]['id']}")
    assert db.scalars(select(Families)).all() == []
    assert ravi.post("/family/invites/accept", json={"token": outbox[0]["token"]}).status_code == 404


def test_closing_an_account_leaves_the_family(api, family, ravi, outbox, db):
    join(api, ravi, outbox)
    assert api.post("/users/me/deactivate", json={"password": PASSWORD}).status_code == 204
    assert names(ravi) == ["Ravi"]
    assert ravi.get("/family").json()["family"]["is_owner"] is True
    assert len(db.scalars(select(FamilyMembers)).all()) == 1


def test_no_number_and_no_email_of_others_is_sent(api, family, ravi, outbox):
    join(api, ravi, outbox)
    answer = ravi.get("/family")
    assert "asha@example.com" not in answer.text
    assert all(
        isinstance(member["id"], str) and len(member["id"]) == 22 for member in answer.json()["family"]["members"]
    )
