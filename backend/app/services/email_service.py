"""Writes the emails of the app and hands them to the SMTP client."""

import logging
from email.message import EmailMessage
from email.utils import formataddr, parseaddr
from html import escape

from app.clients import smtp_client
from app.core.config import settings
from app.core.errors import SourceUnavailable

log = logging.getLogger(__name__)


def one_line(text: str) -> str:
    """Names are typed by users, so nothing in them may start a new line or a new header."""
    return " ".join("".join(char if char.isprintable() else " " for char in text).split())


def can_send() -> bool:
    return settings.email_enabled or settings.ENVIRONMENT == "dev"


def asks_to_confirm() -> bool:
    """On a developer's computer without email nobody waits for a link that never comes. Everywhere else they do."""
    return settings.email_enabled or settings.ENVIRONMENT != "dev"


def _sender() -> str:
    name, address = parseaddr(settings.email_sender)
    return formataddr((name or "Kosh", address))


def _send(to: str, subject: str, text: str, html: str) -> None:
    if not settings.email_enabled:
        if settings.ENVIRONMENT != "dev":
            raise SourceUnavailable("Email is not set up on this server, so nothing can be sent.")
        log.warning("Emails are off (EMAILS_ON), so this one was not sent:\n%s\n\n%s", subject, text)
        return
    message = EmailMessage()
    message["From"] = _sender()
    message["To"] = to
    message["Subject"] = subject
    message.set_content(text)
    message.add_alternative(html, subtype="html")
    smtp_client.send(message)


def _write(to: str, subject: str, before: list[str], button: tuple[str, str], after: list[str]) -> None:
    """The same words twice: plain, and with a button."""
    label, link = button
    text = "\n\n".join((*before, f"{label}: {link}", *after))
    html = f"""<!doctype html>
<html lang="en"><body style="margin:0;padding:24px;background:#f4f4f4;font-family:Arial,sans-serif;color:#1a1a1a">
<div style="max-width:520px;margin:0 auto;padding:32px;background:#ffffff;border-radius:16px;line-height:1.5">
<p style="margin:0 0 24px;font-size:20px;font-weight:bold">Kosh</p>
{"".join(f"<p>{escape(line)}</p>" for line in before)}
<p style="margin:28px 0"><a href="{escape(link)}" style="display:inline-block;padding:14px 24px;background:#00C278;
color:#000000;font-weight:bold;text-decoration:none;border-radius:10px;white-space:nowrap">{escape(label)}</a></p>
{"".join(f'<p style="font-size:14px;color:#555555">{escape(line)}</p>' for line in after)}
</div></body></html>"""
    _send(to, subject, text, html)


def send_confirmation(to: str, link: str, hours: int) -> None:
    _write(
        to,
        "Confirm your email for Kosh",
        ["Press the button to confirm that this email address is yours. Then you can log in to Kosh."],
        ("Confirm my email", link),
        [
            f"The link works for {hours} hours.",
            "If you didn't make an account on Kosh, ignore this email. Without the button, the account can't be used.",
        ],
    )


def send_family_invite(to: str, inviter: str, family: str, link: str, days: int) -> None:
    inviter, family = one_line(inviter), one_line(family)
    _write(
        to,
        f"{inviter} invited you to a family on Kosh",
        [
            f"{inviter} asks you to join the family “{family}” on Kosh.",
            "If you accept, everybody in the family can see your investments and what they are worth, and you can see "
            "theirs. You can hide any investment. Your bank accounts, spending and loans stay private. You can leave "
            "at any time.",
        ],
        ("See the invite", link),
        [
            f"The link works for {days} days and only for you, so don't pass it on. Log in with this email address.",
            "If you don't know this person, ignore this email. Nothing is shared until you accept.",
        ],
    )
