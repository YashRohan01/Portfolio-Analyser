"""Google login against a stand-in for Google, with a real signing key."""

import json
from datetime import datetime, timedelta, timezone
from urllib.parse import parse_qs, urlparse

import jwt
import pytest
import requests
from cryptography.hazmat.primitives.asymmetric import rsa
from sqlalchemy import func, select

from app.clients import google_client
from app.models import Users
from tests.conftest import PASSWORD

KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
OTHER_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


@pytest.fixture(autouse=True)
def google_keys(monkeypatch):
    public = json.loads(jwt.algorithms.RSAAlgorithm.to_jwk(KEY.public_key()))

    class Keys:
        def get_signing_key_from_jwt(self, token):
            return jwt.PyJWK({**public, "kid": "1", "alg": "RS256"})

    monkeypatch.setattr(google_client, "_signing_keys", lambda: Keys())


def start(client):
    """Click the Google button and return the parameters sent to Google."""
    response = client.get("/auth/google/login")
    assert response.status_code == 302
    return {key: values[0] for key, values in parse_qs(urlparse(response.headers["location"]).query).items()}


def id_token(claims):
    """What Google signs for this person. `key` signs it with another key."""
    now = datetime.now(timezone.utc)
    key = claims.pop("key", KEY)
    claims = {
        "iss": "https://accounts.google.com",
        "aud": "test-client-id",
        "sub": "google-123",
        "email": "asha@example.com",
        "email_verified": True,
        "given_name": "Asha",
        "family_name": "Rao",
        "iat": now,
        "exp": now + timedelta(minutes=5),
        **claims,
    }
    return jwt.encode(claims, key, algorithm="RS256")


def answer(network, sent, **changes):
    """Make Google answer the code swap with an ID token."""
    network.post(google_client.TOKEN_URL, json={"id_token": id_token({"nonce": sent["nonce"], **changes})})


def finish(client, sent, **params):
    return client.get("/auth/google/callback", params={"code": "abc", "state": sent["state"], **params})


def failed(response):
    return response.headers["location"] == "http://frontend.test/login?error=google"


def test_first_google_login_creates_an_account(client, network, db):
    sent = start(client)
    assert sent["code_challenge_method"] == "S256"
    answer(network, sent)
    response = finish(client, sent)
    assert response.headers["location"] == "http://frontend.test"
    created = db.scalar(select(Users))
    assert (created.google_sub, created.email, created.password_hash) == ("google-123", "asha@example.com", None)
    assert client.post("/auth/refresh").status_code == 200


def test_the_verifier_and_secret_are_sent_to_google(client, network):
    sent = start(client)
    answer(network, sent)
    finish(client, sent)
    body = parse_qs(network.calls[0].request.body)
    assert body["client_secret"] == ["test-client-secret"]
    assert len(body["code_verifier"][0]) >= 43


def test_second_google_login_uses_the_same_account(client, network, make_user, db):
    make_user("old-address@example.com", google_sub="google-123", password_hash=None)
    sent = start(client)
    answer(network, sent)
    assert finish(client, sent).headers["location"] == "http://frontend.test"
    assert db.scalar(select(func.count(Users.id))) == 1


def test_existing_password_account_must_confirm_its_password(client, network, user, db):
    sent = start(client)
    answer(network, sent)
    assert finish(client, sent).headers["location"] == "http://frontend.test/link-google"
    assert "refresh_token" not in client.cookies
    assert client.post("/auth/google/link", json={"password": "wrong"}).status_code == 401
    db.refresh(user)
    assert user.google_sub is None

    assert client.post("/auth/google/link", json={"password": PASSWORD}).status_code == 200
    db.refresh(user)
    assert user.google_sub == "google-123"


def test_linking_without_a_google_login_is_refused(client, user):
    assert client.post("/auth/google/link", json={"password": PASSWORD}).status_code == 401


@pytest.mark.parametrize(
    "changes",
    [
        {"nonce": "someone-elses"},
        {"aud": "another-app"},
        {"iss": "https://evil.example"},
        {"email_verified": False},
        {"email_verified": "false"},
        {"exp": datetime(2020, 1, 1, tzinfo=timezone.utc)},
        {"key": OTHER_KEY},
    ],
    ids=["nonce", "audience", "issuer", "unverified", "unverified text", "expired", "signature"],
)
def test_untrustworthy_answers_are_refused(client, network, db, changes):
    sent = start(client)
    answer(network, sent, **changes)
    assert failed(finish(client, sent))
    assert db.scalar(select(func.count(Users.id))) == 0


def test_wrong_state_is_refused(client, network):
    sent = start(client)
    answer(network, sent)
    assert failed(finish(client, sent, state="forged"))


def test_callback_in_another_browser_is_refused(client, network):
    sent = start(client)
    answer(network, sent)
    client.cookies.clear()
    assert failed(finish(client, sent))


def test_cancelling_at_google_returns_to_login(client):
    sent = start(client)
    assert failed(client.get("/auth/google/callback", params={"error": "access_denied", "state": sent["state"]}))


@pytest.mark.parametrize("reply", [{"status": 400, "json": {}}, {"body": requests.ConnectionError()}])
def test_google_errors_return_to_login(client, network, reply):
    sent = start(client)
    network.post(google_client.TOKEN_URL, **reply)
    assert failed(finish(client, sent))


def test_disabled_account_cannot_use_google(client, network, make_user):
    make_user(google_sub="google-123", is_active=False)
    sent = start(client)
    answer(network, sent)
    assert failed(finish(client, sent))


def test_google_is_hidden_when_not_set_up(client, monkeypatch):
    assert client.get("/auth/config").json()["google_enabled"] is True
    monkeypatch.setattr("app.core.config.settings.GOOGLE_CLIENT_ID", "")
    assert client.get("/auth/config").json()["google_enabled"] is False
    assert client.get("/auth/google/login").status_code == 404


def test_google_cannot_get_around_the_list(client, network, monkeypatch, db):
    monkeypatch.setattr("app.core.config.settings.SIGN_UP_EMAILS", "someone@example.com")
    sent = start(client)
    answer(network, sent)
    assert finish(client, sent).headers["location"].endswith("/login?error=closed")
    assert db.scalar(select(Users)) is None


def test_google_takes_over_an_address_nobody_confirmed(client, network, make_user, db):
    make_user(awaits_confirmation=True)
    sent = start(client)
    answer(network, sent)
    assert finish(client, sent).headers["location"] == "http://frontend.test"
    user = db.scalar(select(Users))
    assert (user.google_sub, user.has_password, user.awaits_confirmation) == ("google-123", False, False)


# ---------- In the Android app ----------


def ask_phone(client, **changes):
    """Start in the app and send back what Android's list of accounts gives for it."""
    begun = client.get("/auth/app/google").json()
    assert begun["client_id"] == "test-client-id"
    token = id_token({"nonce": begun["nonce"], **changes})
    return client.post("/auth/app/google", json={"attempt": begun["attempt"], "id_token": token})


def test_the_app_logs_in_with_google_without_a_cookie(client, db):
    response = ask_phone(client)
    assert response.status_code == 200
    assert "set-cookie" not in response.headers
    session = response.json()["session"]
    headers = {"Authorization": f"Bearer {session['access_token']}"}
    assert client.get("/users/me", headers=headers).json()["email"] == "asha@example.com"
    assert client.post("/auth/app/refresh", json={"refresh_token": session["refresh_token"]}).status_code == 200


@pytest.mark.parametrize("changes", [{"nonce": "another"}, {"aud": "someone-else"}, {"key": OTHER_KEY}])
def test_the_app_can_not_pass_on_a_borrowed_answer(client, db, changes):
    assert ask_phone(client, **changes).status_code == 401
    assert db.scalar(select(func.count(Users.id))) == 0


def test_an_answer_needs_the_attempt_it_belongs_to(client):
    first, second = (client.get("/auth/app/google").json() for _ in range(2))
    token = id_token({"nonce": first["nonce"]})
    for attempt in (second["attempt"], "made-up"):
        assert client.post("/auth/app/google", json={"attempt": attempt, "id_token": token}).status_code == 401


def test_the_app_connects_google_after_the_password(client, user, db):
    waiting = ask_phone(client, email=user.email).json()
    assert waiting["session"] is None
    link = {"link_token": waiting["link_token"]}
    assert client.post("/auth/app/google/link", json={**link, "password": "wrong"}).status_code == 401
    assert client.post("/auth/app/google/link", json={**link, "password": PASSWORD}).status_code == 200
    db.refresh(user)
    assert user.google_sub == "google-123"
    assert ask_phone(client, email=user.email).json()["session"]


def test_the_app_can_not_get_around_the_list(client, monkeypatch):
    monkeypatch.setattr("app.core.config.settings.SIGN_UP_EMAILS", "someone@example.com")
    response = ask_phone(client)
    assert response.status_code == 403
    assert response.json()["detail"]


def test_the_app_hears_when_google_is_not_set_up(client, monkeypatch):
    monkeypatch.setattr("app.core.config.settings.GOOGLE_CLIENT_ID", "")
    assert client.get("/auth/app/google").status_code == 404
