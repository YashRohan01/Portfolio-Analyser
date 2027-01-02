from datetime import date
from decimal import Decimal
from typing import Literal

from pydantic import BaseModel, ConfigDict

from app.schemas.entries import EntryKind
from app.schemas.ids import AccountId, VoiceRequestId


class Heard(BaseModel):
    """All that the AI may answer. Whatever is said, it can only fill in these fields."""

    model_config = ConfigDict(extra="forbid")

    kind: EntryKind | None
    amount: float | None
    payee: str | None
    account: str | None
    to_account: str | None
    date: str | None
    note: str | None


class HeardOne(Heard):
    """One of several, with the part of the message that it comes from."""

    words: str | None


class HeardSeveral(BaseModel):
    model_config = ConfigDict(extra="forbid")

    transactions: list[HeardOne]


class Highlight(BaseModel):
    """Something to look at before saving."""

    field: Literal[
        "kind",
        "amount",
        "account_id",
        "to_account_id",
        "entry_date",
        "payee",
        "name",
        "start_date",
        "changes",
        "trades",
    ]
    text: str


class VoiceDraft(BaseModel):
    """The form, filled in from what was said. Nothing is saved yet."""

    transcript: str
    kind: EntryKind  # the button that was pressed, or what the words say when one button is for every type
    kind_said: EntryKind | None = None  # only when the words disagree with the button
    amount: Decimal | None = None
    account_id: AccountId | None = None
    to_account_id: AccountId | None = None
    entry_date: date
    payee: str | None = None
    note: str | None = None
    highlights: list[Highlight] = []


class VoiceDraftOut(VoiceDraft):
    request_id: VoiceRequestId


class VoiceSettings(BaseModel):
    enabled: bool
    max_seconds: int
    investment_seconds: int  # for a SIP or trades, which take longer to tell
    sent_to: list[str]  # the companies that may get the recording
