"""Sends an email through whichever SMTP service the settings name."""

import logging
import smtplib
import ssl
from email.message import EmailMessage

from app.core.config import settings
from app.core.errors import SourceUnavailable

log = logging.getLogger(__name__)

TIMEOUT_SECONDS = 15
ENCRYPTED_FROM_THE_START = 465


def _password() -> str:
    """Google shows an app password in groups of four letters, and people copy it with the spaces."""
    return "".join(settings.SMTP_PASSWORD.get_secret_value().split())


def _connect() -> smtplib.SMTP:
    host, port = settings.SMTP_HOST.strip(), settings.SMTP_PORT
    if port == ENCRYPTED_FROM_THE_START:
        return smtplib.SMTP_SSL(host, port, timeout=TIMEOUT_SECONDS, context=ssl.create_default_context())
    server = smtplib.SMTP(host, port, timeout=TIMEOUT_SECONDS)
    try:
        server.starttls(context=ssl.create_default_context())  # fails rather than send anything unencrypted
    except Exception:
        server.close()
        raise
    return server


def send(message: EmailMessage) -> None:
    try:
        with _connect() as server:
            if settings.SMTP_USER.strip():
                server.login(settings.SMTP_USER.strip(), _password())
            server.send_message(message)
    except smtplib.SMTPAuthenticationError as exc:
        log.error("The email service refused SMTP_USER and SMTP_PASSWORD (code %s)", exc.smtp_code)
        raise SourceUnavailable("The email service refused the login. Check SMTP_USER and SMTP_PASSWORD.") from exc
    except (smtplib.SMTPException, OSError) as exc:
        log.error("The email could not be sent: %s", type(exc).__name__)  # the full error can name the receiver
        raise SourceUnavailable("The email could not be sent. Try again in a few minutes.") from exc
