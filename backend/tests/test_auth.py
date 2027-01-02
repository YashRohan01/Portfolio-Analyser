import re
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from sqlalchemy import select, update

from app.clients import smtp_client
from app.core.config import settings
from app.core.security import create_access_token, create_token
from app.models import RefreshTokens, Users
from app.services import user_service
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
        create_access_token("someone", None, expires_minutes=-1),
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
    assert client.get("/users/me", headers=bearer(create_access_token("nobody", None))).status_code == 401


def test_disabled_account_is_refused_with_an_old_token_and_at_login(client, make_user):
    disabled = make_user(is_active=False)
    assert (
        client.get(
            "/users/me", headers=bearer(create_access_token(disabled.public_id, disabled.password_hash))
        ).status_code
        == 403
    )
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


def test_the_address_of_the_app_gets_no_further_with_a_login_of_the_website(client, user):
    login(client)
    # Other programs on a computer can be at this address too. The app itself sends its token, not a cookie
    assert client.post("/auth/refresh", headers={"Origin": "https://localhost"}).status_code == 403
    assert client.post("/auth/refresh", headers={"Origin": "http://localhost:5173"}).status_code == 200


def use(client, token):
    """Refresh with this token, and return the new one."""
    client.cookies.clear()
    client.cookies.set("refresh_token", token)
    response = client.post("/auth/refresh")
    return response.cookies.get("refresh_token") if response.status_code == 200 else None


def let_time_pass(db):
    """More than the grace period, for every token that was swapped."""
    db.execute(
        update(RefreshTokens)
        .where(RefreshTokens.revoked_at.is_not(None))
        .values(revoked_at=RefreshTokens.revoked_at - timedelta(minutes=5))
    )
    db.commit()


def test_a_refresh_whose_answer_got_lost_can_be_repeated_much_later(client, user, db):
    login(client)
    token = client.cookies["refresh_token"]
    assert use(client, token)  # the phone never saw this answer
    let_time_pass(db)
    second = use(client, token)
    assert second
    let_time_pass(db)
    assert use(client, second)


def test_reusing_an_old_refresh_token_cancels_every_session(client, user, db):
    login(client)
    stolen = client.cookies["refresh_token"]
    current = use(client, use(client, stolen))  # the new one was used, so it arrived
    let_time_pass(db)
    assert use(client, stolen) is None
    assert use(client, current) is None


def test_a_thief_who_refreshes_first_is_found_out(client, user, db):
    login(client)
    stolen = client.cookies["refresh_token"]
    of_the_thief = use(client, stolen)
    of_the_owner = use(client, stolen)
    of_the_thief = use(client, of_the_thief)
    let_time_pass(db)
    assert use(client, of_the_owner) is None
    assert use(client, of_the_thief) is None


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


def test_logout_also_stops_the_token_before(client, user):
    login(client)
    before = client.cookies["refresh_token"]
    after = use(client, before)
    client.cookies.clear()
    client.cookies.set("refresh_token", after)
    client.post("/auth/logout")
    assert use(client, before) is None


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


def test_a_new_password_ends_every_login_at_once(client, api, user):
    """Also the access token that somebody else may have, which would work for half an hour otherwise."""
    change = {"current_password": PASSWORD, "new_password": "a new password"}
    assert api.post("/users/me/password", json=change).status_code == 204
    assert api.get("/users/me").status_code == 401
    token = login(client, password="a new password").json()["access_token"]
    assert client.get("/users/me", headers=bearer(token)).status_code == 200


@pytest.mark.parametrize("password", ["password123", "Qwerty123", "aaaaaaaaaa", "asha@home.example", "asha"])
def test_a_password_that_is_guessed_first_is_refused(client, password):
    details = {**NEW_USER, "email": "asha@home.example", "password": password}
    assert client.post("/users/create-new-user", json=details).status_code == 422


@pytest.mark.parametrize("origin", ["https://evil.example", "null", "http://frontend.test.evil.example"])
def test_another_website_can_not_log_somebody_in_or_out(client, user, origin):
    """It could log them in to its own account, and they would write down their money there."""
    other_site = {"Origin": origin}
    form = {"username": user.email, "password": PASSWORD}
    refused = client.post("/auth/login", data=form, headers=other_site)
    assert (refused.status_code, refused.headers.get("set-cookie")) == (403, None)
    login(client)
    for path in ("/auth/refresh", "/auth/logout"):
        assert client.post(path, headers=other_site).status_code == 403
    assert client.post("/auth/refresh").status_code == 200


@pytest.mark.parametrize("origin", ["http://frontend.test", "http://localhost:5173", "http://testserver"])
def test_its_own_pages_can_log_in(client, user, origin):
    form = {"username": user.email, "password": PASSWORD}
    assert client.post("/auth/login", data=form, headers={"Origin": origin}).status_code == 200


def test_google_account_can_set_its_first_password(client, make_user):
    account = make_user("g@example.com", password_hash=None, google_sub="1")
    headers = bearer(create_access_token(account.public_id, account.password_hash))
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


# ---------- The phone app ----------


def test_the_app_gets_its_tokens_without_a_cookie(client, user):
    signed_in = client.post("/auth/app/login", json={"email": "asha@example.com", "password": PASSWORD})
    assert signed_in.status_code == 200
    assert "set-cookie" not in signed_in.headers
    renewed = client.post("/auth/app/refresh", json={"refresh_token": signed_in.json()["refresh_token"]})
    assert client.get("/users/me", headers=bearer(renewed.json()["access_token"])).status_code == 200
    assert client.post("/auth/app/logout", json={"refresh_token": renewed.json()["refresh_token"]}).status_code == 204
    for answer in (signed_in, renewed):
        again = client.post("/auth/app/refresh", json={"refresh_token": answer.json()["refresh_token"]})
        assert again.status_code == 401


def test_the_app_never_uses_the_cookie_of_a_browser(client, user):
    login(client)
    assert client.post("/auth/app/refresh", json={}).status_code == 422
    assert client.post("/auth/app/refresh", json={"refresh_token": "made-up"}).status_code == 401


def test_guessing_in_the_app_counts_like_on_the_website(client, user):
    for _ in range(5):
        client.post("/auth/app/login", json={"email": "asha@example.com", "password": "wrong"})
    assert login(client).status_code == 429


# ---------- Who can join ----------


@pytest.mark.parametrize("environment", ["dev", "prod"])
@pytest.mark.parametrize(
    ("listed", "status"), [("", 201), ("someone@example.com", 403), ("someone@example.com, new@example.com", 201)]
)
def test_everybody_can_join_unless_there_is_a_list(client, monkeypatch, outbox, environment, listed, status):
    monkeypatch.setattr(settings, "ENVIRONMENT", environment)
    monkeypatch.setattr(settings, "SIGN_UP_EMAILS", listed)
    assert client.post("/users/create-new-user", json=NEW_USER).status_code == status
    assert client.get("/auth/config").json()["sign_up_open"] is not bool(listed)


def test_somebody_with_an_account_needs_no_list(client, user, monkeypatch):
    monkeypatch.setattr(settings, "SIGN_UP_EMAILS", "someone@example.com")
    assert login(client).status_code == 200


# ---------- Showing that an email address is one's own ----------


@pytest.fixture
def outbox(monkeypatch):
    """Email is set up, and every message lands here instead of being sent."""
    sent = []
    monkeypatch.setattr(settings, "EMAILS_ON", True)
    monkeypatch.setattr(settings, "SMTP_HOST", "smtp.test")
    monkeypatch.setattr(settings, "EMAIL_FROM", "Kosh <hello@kosh.test>")
    monkeypatch.setattr(smtp_client, "send", sent.append)
    return sent


def link_token(message) -> str:
    text = message.get_body(("plain",)).get_content()
    return re.search(r"/confirm-email#(\S+)", text)[1]


def join(client, password="long enough"):
    return client.post("/users/create-new-user", json={**NEW_USER, "password": password})


def test_while_emails_are_off_nobody_waits_for_one(client, outbox, monkeypatch):
    join(client)
    assert login(client, NEW_USER["email"], "long enough").status_code == 403
    monkeypatch.setattr(settings, "EMAILS_ON", False)  # the rest stays filled in
    assert login(client, NEW_USER["email"], "long enough").status_code == 200
    second = client.post("/users/create-new-user", json={**NEW_USER, "email": "b@example.com"})
    assert second.json()["awaits_confirmation"] is False
    assert len(outbox) == 2  # both from before


def test_a_new_account_works_once_its_email_is_confirmed(client, outbox):
    assert join(client).json()["awaits_confirmation"] is True
    assert outbox[0]["To"] == "new@example.com"
    assert outbox[0]["From"] == "Kosh <hello@kosh.test>"
    assert client.post("/auth/confirm-email", json={"token": link_token(outbox[0])}).status_code == 204
    assert login(client, "new@example.com", "long enough").status_code == 200
    # Opening the link twice does no harm
    assert client.post("/auth/confirm-email", json={"token": link_token(outbox[0])}).status_code == 204


@pytest.mark.parametrize("path", ["/auth/login", "/auth/app/login"])
def test_logging_in_too_early_sends_another_link(client, outbox, path):
    join(client)
    form = {"data": {"username": "new@example.com", "password": "long enough"}}
    body = {"json": {"email": "new@example.com", "password": "long enough"}}
    response = client.post(path, **(form if path == "/auth/login" else body))
    assert response.status_code == 403
    assert "Confirm your email first" in response.json()["detail"]
    assert "set-cookie" not in response.headers
    assert client.post("/auth/confirm-email", json={"token": link_token(outbox[1])}).status_code == 204


def test_a_wrong_password_sends_nothing(client, outbox):
    join(client)
    assert login(client, "new@example.com", "a wrong one").status_code == 401
    assert len(outbox) == 1


def test_a_stranger_can_not_hold_an_address(client, outbox):
    join(client, "the stranger's password")
    assert join(client, "the owner's password").status_code == 201
    # The stranger's link confirms nothing any more, and neither does the stranger's password
    assert client.post("/auth/confirm-email", json={"token": link_token(outbox[0])}).status_code == 401
    assert client.post("/auth/confirm-email", json={"token": link_token(outbox[1])}).status_code == 204
    assert login(client, "new@example.com", "the stranger's password").status_code == 401
    assert login(client, "new@example.com", "the owner's password").status_code == 200
    assert join(client).status_code == 409


def test_one_address_gets_five_emails_a_day_at_most(client, outbox):
    answers = [join(client).status_code for _ in range(6)]
    assert answers == [201] * 5 + [429]
    assert len(outbox) == 5


@pytest.mark.parametrize("token", ["made-up", ""])
def test_a_made_up_link_confirms_nothing(client, token):
    assert client.post("/auth/confirm-email", json={"token": token}).status_code == 401


def test_a_login_token_is_not_a_link(client, user):
    token = create_access_token(user.public_id, user.password_hash)
    assert client.post("/auth/confirm-email", json={"token": token}).status_code == 401


def test_without_email_on_the_internet_only_google_makes_accounts(client, monkeypatch, user):
    monkeypatch.setattr(settings, "ENVIRONMENT", "prod")
    assert client.get("/auth/config").json()["password_sign_up"] is False
    refused = join(client)
    assert refused.status_code == 403
    assert "Google" in refused.json()["detail"]
    assert login(client).status_code == 200  # accounts from before are not asked


def test_nobody_is_found_before_they_confirmed(client, db, outbox):
    join(client)
    assert user_service.find_by_username_or_email(db, "new@example.com") is None
