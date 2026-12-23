from datetime import datetime, timedelta, timezone

import jwt
import pytest
from sqlalchemy import select

from app.core.config import settings
from app.core.security import create_access_token, create_token
from app.models import RefreshTokens, Users
from tests.conftest import PASSWORD

NEW_USER = {"email": "New@Example.com", "password": "long enough", "first_name": "New", "last_name": "User"}


def login(client, email="asha@example.com", password=PASSWORD):
    return client.post("/auth/login", data={"username": email, "password": password})


def bearer(token):
    return {"Authorization": f"Bearer {token}"}


# ---------- Sign-up ----------


def test_sign_up_stores_a_hash_and_never_returns_it(client, db):
    response = client.post("/users/create-new-user", json=NEW_USER)
    assert response.status_code == 201
    assert "password" not in response.text.replace("has_password", "")
    stored = db.scalar(select(Users))
    assert stored.email == "new@example.com"
    assert stored.password_hash.startswith("$argon2")
    assert "long enough" not in stored.password_hash


def test_sign_up_refuses_an_email_that_differs_only_in_case(client):
    client.post("/users/create-new-user", json=NEW_USER)
    assert client.post("/users/create-new-user", json={**NEW_USER, "email": "NEW@example.com"}).status_code == 409


@pytest.mark.parametrize(
    "change", [{"email": "nope"}, {"password": "short"}, {"first_name": ""}, {"password": "x" * 129}]
)
def test_sign_up_refuses_bad_details(client, change):
    assert client.post("/users/create-new-user", json={**NEW_USER, **change}).status_code == 422


# ---------- Password login ----------


def test_login_gives_a_token_that_works(client, user):
    token = login(client).json()["access_token"]
    me = client.get("/users/me", headers=bearer(token))
    assert me.json()["email"] == user.email


def test_login_ignores_email_case_even_for_accounts_stored_in_mixed_case(client, make_user):
    make_user("Mixed@Example.com")
    assert login(client, "mixed@example.COM").status_code == 200


def test_wrong_password_and_unknown_email_get_the_same_answer(client, user):
    wrong, unknown = login(client, password="wrong"), login(client, email="nobody@example.com")
    assert (wrong.status_code, wrong.json()) == (unknown.status_code, unknown.json())
    assert wrong.status_code == 401


def test_google_only_account_cannot_log_in_with_a_password(client, make_user):
    make_user("g@example.com", password_hash=None, google_sub="1")
    assert login(client, "g@example.com", "").status_code in (401, 422)
    assert login(client, "g@example.com", "anything").status_code == 401


def test_guessing_is_blocked_after_five_failures_even_with_the_right_password(client, user):
    for _ in range(5):
        assert login(client, password="wrong").status_code == 401
    assert login(client).status_code == 429


def test_a_successful_login_resets_the_failure_count(client, user):
    for _ in range(4):
        login(client, password="wrong")
    assert login(client).status_code == 200
    assert login(client, password="wrong").status_code == 401


# ---------- Access tokens ----------


@pytest.mark.parametrize(
    "token",
    [
        "garbage",
        create_access_token("someone", expires_minutes=-1),
        create_token("google_link", 5, sub="1"),
        jwt.encode(
            {"sub": "1", "purpose": "access", "iat": 0, "exp": datetime.now(timezone.utc) + timedelta(hours=1)},
            "a-different-secret-that-is-long-enough",
            algorithm="HS256",
        ),
        jwt.encode({"sub": "1", "purpose": "access", "iat": 0, "exp": 9999999999}, None, algorithm="none"),
    ],
    ids=["garbage", "expired", "wrong purpose", "wrong key", "unsigned"],
)
def test_bad_tokens_are_refused(client, user, token):
    assert client.get("/users/me", headers=bearer(token)).status_code == 401


def test_token_of_a_missing_user_is_refused(client):
    assert client.get("/users/me", headers=bearer(create_access_token("nobody"))).status_code == 401


def test_disabled_account_is_refused_with_an_old_token_and_at_login(client, make_user):
    disabled = make_user(is_active=False)
    assert client.get("/users/me", headers=bearer(create_access_token(disabled.public_id))).status_code == 403
    assert login(client).status_code == 401


# ---------- Refresh tokens ----------


def test_refresh_cookie_is_hidden_from_scripts_and_stored_as_a_hash(client, user, db):
    response = login(client)
    assert "HttpOnly" in response.headers["set-cookie"]
    assert db.scalar(select(RefreshTokens)).token_hash != client.cookies["refresh_token"]


def test_refresh_swaps_the_token(client, user):
    login(client)
    old = client.cookies["refresh_token"]
    response = client.post("/auth/refresh")
    assert response.status_code == 200
    assert client.cookies["refresh_token"] != old
    assert client.get("/users/me", headers=bearer(response.json()["access_token"])).status_code == 200


def test_reusing_an_old_refresh_token_cancels_every_session(client, user, db):
    login(client)
    stolen = client.cookies["refresh_token"]
    client.post("/auth/refresh")
    current = client.cookies["refresh_token"]
    first = db.scalar(select(RefreshTokens).order_by(RefreshTokens.id))
    first.revoked_at = datetime.now(timezone.utc) - timedelta(minutes=5)
    db.commit()

    for token in (stolen, current):
        client.cookies.clear()
        client.cookies.set("refresh_token", token)
        assert client.post("/auth/refresh").status_code == 401


def test_two_tabs_refreshing_together_both_stay_logged_in(client, user):
    login(client)
    shared = client.cookies["refresh_token"]
    for _ in range(2):
        client.cookies.clear()
        client.cookies.set("refresh_token", shared)
        assert client.post("/auth/refresh").status_code == 200


def test_expired_or_missing_refresh_token_is_refused(client, user, db):
    assert client.post("/auth/refresh").status_code == 401
    login(client)
    db.scalar(select(RefreshTokens)).expires_at = datetime.now(timezone.utc) - timedelta(seconds=1)
    db.commit()
    assert client.post("/auth/refresh").status_code == 401


def test_logout_stops_the_refresh_token_at_once(client, user):
    login(client)
    token = client.cookies["refresh_token"]
    assert client.post("/auth/logout").status_code == 204
    client.cookies.clear()
    client.cookies.set("refresh_token", token)
    assert client.post("/auth/refresh").status_code == 401


# ---------- Account changes ----------


def test_change_password_needs_the_current_one_and_ends_sessions(client, api, user):
    login(client)
    body = {"current_password": "wrong", "new_password": "a new password"}
    assert api.post("/users/me/password", json=body).status_code == 401
    assert api.post("/users/me/password", json={**body, "current_password": PASSWORD}).status_code == 204
    assert client.post("/auth/refresh").status_code == 401
    assert login(client).status_code == 401
    assert login(client, password="a new password").status_code == 200


def test_google_account_can_set_its_first_password(client, make_user):
    account = make_user("g@example.com", password_hash=None, google_sub="1")
    headers = bearer(create_access_token(account.public_id))
    assert (
        client.post("/users/me/password", json={"new_password": "first password"}, headers=headers).status_code == 204
    )
    assert login(client, "g@example.com", "first password").status_code == 200


def test_deactivate_keeps_the_data_but_blocks_the_account(api, user, db):
    assert api.post("/users/me/deactivate", json={"password": "wrong"}).status_code == 401
    assert api.post("/users/me/deactivate", json={"password": PASSWORD}).status_code == 204
    assert api.get("/users/me").status_code == 403
    assert db.scalar(select(Users.id).where(Users.id == user.id)) is not None


def test_admin_token_check():
    from app.core.security import verify_admin_token

    assert verify_admin_token(settings.ADMIN_TOKEN.get_secret_value())
    assert not verify_admin_token("wrong")
    assert not verify_admin_token(None)
