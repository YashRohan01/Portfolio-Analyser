"""Emails are checked up to the point where they would leave the computer."""

import logging
import smtplib

import pytest
from pydantic import SecretStr

from app.clients import smtp_client
from app.core.config import settings
from app.core.errors import SourceUnavailable
from app.services import email_service

INVITE = {
    "to": "ravi@example.com",
    "inviter": "Asha",
    "family": "Sharma",
    "link": "http://app.test/invites#t0k",
    "days": 7,
}


class FakeServer:
    """Stands in for smtplib.SMTP and writes down what it was asked."""

    made: list["FakeServer"] = []
    refuses_login = False
    has_encryption = True

    def __init__(self, host, port, **options):
        self.address, self.steps, self.sent = (host, port), [], []
        FakeServer.made.append(self)

    def __enter__(self):
        return self

    def __exit__(self, *_):
        self.close()

    def close(self):
        self.steps.append("close")

    def starttls(self, context):
        if not self.has_encryption:
            raise smtplib.SMTPNotSupportedError("STARTTLS extension not supported by server.")
        assert context.check_hostname
        self.steps.append("encrypt")

    def login(self, user, password):
        if self.refuses_login:
            raise smtplib.SMTPAuthenticationError(535, b"Bad credentials")
        self.steps.append(("login", user, password))

    def send_message(self, message):
        self.steps.append("send")
        self.sent.append(message)


@pytest.fixture
def server(monkeypatch):
    monkeypatch.setattr(FakeServer, "made", [])
    monkeypatch.setattr(smtplib, "SMTP", FakeServer)
    monkeypatch.setattr(smtplib, "SMTP_SSL", FakeServer)
    for name, value in {
        "EMAILS_ON": True,
        "SMTP_HOST": "smtp.gmail.com",
        "SMTP_PORT": 587,
        "SMTP_USER": "kosh@gmail.com",
        "SMTP_PASSWORD": SecretStr("abcd efgh ijkl mnop"),
        "EMAIL_FROM": "",
    }.items():
        monkeypatch.setattr(settings, name, value)
    return FakeServer


def test_it_is_encrypted_before_the_password_is_sent(server):
    email_service.send_family_invite(**INVITE)
    [used] = server.made
    assert used.address == ("smtp.gmail.com", 587)
    assert used.steps == ["encrypt", ("login", "kosh@gmail.com", "abcdefghijklmnop"), "send", "close"]


def test_port_465_is_encrypted_from_the_start(server, monkeypatch):
    monkeypatch.setattr(settings, "SMTP_PORT", 465)
    email_service.send_family_invite(**INVITE)
    assert "encrypt" not in server.made[0].steps
    assert server.made[0].sent


def test_nothing_is_sent_without_encryption(server, monkeypatch):
    monkeypatch.setattr(server, "has_encryption", False)
    with pytest.raises(SourceUnavailable):
        email_service.send_family_invite(**INVITE)
    assert server.made[0].steps == ["close"]


@pytest.mark.parametrize(
    ("given", "seen"),
    [
        ("", "Kosh <kosh@gmail.com>"),
        ("hello@kosh.app", "Kosh <hello@kosh.app>"),
        ("Kosh invites <hello@kosh.app>", "Kosh invites <hello@kosh.app>"),
    ],
)
def test_the_sender(server, monkeypatch, given, seen):
    monkeypatch.setattr(settings, "EMAIL_FROM", given)
    email_service.send_family_invite(**INVITE)
    assert server.made[0].sent[0]["From"] == seen


def test_what_the_invite_says(server):
    email_service.send_family_invite(**INVITE)
    message = server.made[0].sent[0]
    assert message["To"] == "ravi@example.com"
    assert message["Subject"] == "Asha invited you to a family on Kosh"
    for kind in ("plain", "html"):
        body = message.get_body((kind,)).get_content()
        assert "http://app.test/invites#t0k" in body
        assert "Nothing is shared until you accept" in body


def test_names_cannot_add_headers_or_markup(server):
    email_service.send_family_invite(
        **{**INVITE, "inviter": "Eve\r\nBcc: all@example.com", "family": '<a href="http://bad.test">Prize</a>'}
    )
    message = server.made[0].sent[0]
    assert message["Bcc"] is None
    assert message["Subject"] == "Eve Bcc: all@example.com invited you to a family on Kosh"
    assert '<a href="http://bad.test">' not in message.get_body(("html",)).get_content()


def test_a_refused_login_says_which_settings_to_check(server, monkeypatch, caplog):
    monkeypatch.setattr(server, "refuses_login", True)
    with pytest.raises(SourceUnavailable, match="SMTP_USER and SMTP_PASSWORD"):
        email_service.send_family_invite(**INVITE)
    assert "abcd" not in caplog.text


def test_an_unreachable_service_is_reported(server, monkeypatch, caplog):
    def refuse(*_, **__):
        raise ConnectionRefusedError("ravi@example.com")

    monkeypatch.setattr(smtplib, "SMTP", refuse)
    with pytest.raises(SourceUnavailable, match="Try again"):
        smtp_client.send(None)
    assert "ravi@example.com" not in caplog.text


def test_without_settings_the_text_is_in_the_log_while_developing(caplog):
    with caplog.at_level(logging.WARNING):
        email_service.send_family_invite(**INVITE)
    assert "http://app.test/invites#t0k" in caplog.text


def test_without_settings_a_deployed_server_refuses(monkeypatch, caplog):
    monkeypatch.setattr(settings, "ENVIRONMENT", "prod")
    with pytest.raises(SourceUnavailable, match="not set up"):
        email_service.send_family_invite(**INVITE)
    assert "t0k" not in caplog.text
