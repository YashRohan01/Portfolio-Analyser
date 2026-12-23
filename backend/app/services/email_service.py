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


def _sender() -> str:
    name, address = parseaddr(settings.email_sender)
    return formataddr((name or "Kosha", address))


def _send(to: str, subject: str, text: str, html: str) -> None:
    if not settings.email_enabled:
        if settings.ENVIRONMENT != "dev":
            raise SourceUnavailable("Email is not set up on this server, so invites can't be sent.")
        log.warning("Email is not set up (SMTP_HOST is empty), so this one was not sent:\n%s\n\n%s", subject, text)
        return
    message = EmailMessage()
    message["From"] = _sender()
    message["To"] = to
    message["Subject"] = subject
    message.set_content(text)
    message.add_alternative(html, subtype="html")
    smtp_client.send(message)


def send_family_invite(to: str, inviter: str, family: str, link: str, days: int) -> None:
    inviter, family = one_line(inviter), one_line(family)
    subject = f"{inviter} invited you to a family on Kosha"
    asks = f"{inviter} asks you to join the family “{family}” on Kosha."
    shares = (
        "If you accept, everybody in the family can see your investments and what they are worth, and you can see "
        "theirs. Your bank accounts, spending and loans stay private. You can leave at any time."
    )
    ends = f"The link works for {days} days and only for you, so don't pass it on. Log in with this email address."
    ignore = "If you don't know this person, ignore this email. Nothing is shared until you accept."
    text = "\n\n".join((asks, shares, f"See the invite: {link}", ends, ignore))
    html = f"""<!doctype html>
<html lang="en"><body style="margin:0;padding:24px;background:#f4f4f4;font-family:Arial,sans-serif;color:#1a1a1a">
<div style="max-width:520px;margin:0 auto;padding:32px;background:#ffffff;border-radius:16px;line-height:1.5">
<p style="margin:0 0 24px;font-size:20px;font-weight:bold">Kosha</p>
<p>{escape(asks)}</p>
<p>{escape(shares)}</p>
<p style="margin:28px 0"><a href="{escape(link)}" style="display:inline-block;padding:14px 24px;background:#00C278;
color:#000000;font-weight:bold;text-decoration:none;border-radius:10px;white-space:nowrap">See the invite</a></p>
<p style="font-size:14px;color:#555555">{escape(ends)}</p>
<p style="font-size:14px;color:#555555">{escape(ignore)}</p>
</div></body></html>"""
    _send(to, subject, text, html)
