"""Tries the sample sentences against the real NVIDIA models and says which details came out wrong.

    python -m scripts.try_voice                 the words go straight to the chat model
    python -m scripts.try_voice recordings      also speech to text, from recordings/1.wav, recordings/2.wav and so on

It uses NVIDIA_API_KEY from .env and made-up accounts. It reads and changes nothing in the database.
"""

import json
import sys
import time
from datetime import date
from pathlib import Path

from app.clients import nvidia_client
from app.core.config import BASE_DIR, settings
from app.core.errors import SourceUnavailable
from app.services import voice_checks, voice_workflow
from app.services.voice_checks import Situation, SpokenAccount

TODAY = date(2024, 1, 31)  # the sentences were written for this day
ACCOUNTS = [
    SpokenAccount(1, "HDFC", "SAVINGS", "HDFC Bank", "1234"),
    SpokenAccount(2, "ICICI Credit Card", "CREDIT_CARD", "ICICI Bank", None),
    SpokenAccount(3, "SBI Salary", "SALARY", "State Bank of India", None),
    SpokenAccount(4, "Paytm", "WALLET", None, None),
    SpokenAccount(5, "Cash", "CASH", None, None),
]
IDS = {item.name: item.id for item in ACCOUNTS}
LAST_USED = 1


def expected(item: dict) -> dict:
    return {
        "kind": item["kind"],
        "amount": float(item["amount"]),
        "payee": item["payee"] and item["payee"].lower(),
        "account": IDS.get(item["account"], LAST_USED),
        "to_account": IDS.get(item["to_account"]),
        "date": item["date"] or TODAY.isoformat(),
    }


def main(recordings: Path | None) -> int:
    sentences = json.loads((BASE_DIR / "tests" / "voice_sentences.json").read_text(encoding="utf-8"))
    pause = 60 * (2 if recordings else 1) / settings.NVIDIA_REQUESTS_PER_MINUTE
    wrong = unanswered = 0
    for number, item in enumerate(sentences, 1):
        started = time.monotonic()
        now = Situation(item["button"], ACCOUNTS, None, LAST_USED, TODAY)
        try:
            words = nvidia_client.transcribe((recordings / f"{number}.wav").read_bytes()) if recordings else item["say"]
            draft = voice_checks.check(nvidia_client.extract(voice_workflow.instructions(now), words), words, now)
        except SourceUnavailable:
            unanswered += 1
            print(f"{number:2} no answer {time.monotonic() - started:4.1f}s  {item['say']}")
            time.sleep(max(0, pause - (time.monotonic() - started)))
            continue
        kind = draft.kind_said or draft.kind
        found = {
            "kind": kind,
            "amount": draft.amount and float(draft.amount),
            "payee": draft.payee and draft.payee.lower(),
            "account": draft.account_id,
            "to_account": draft.to_account_id,
            "date": draft.entry_date.isoformat(),
        }
        unlike = {name: (found[name], value) for name, value in expected(item).items() if found[name] != value}
        if kind == "TRANSFER":
            unlike.pop("payee", None)  # not on the form
        else:
            unlike.pop("to_account", None)
        wrong += bool(unlike)
        print(f"{number:2} {'wrong' if unlike else 'right'} {time.monotonic() - started:4.1f}s  {words}")
        for name, (got, wanted) in unlike.items():
            print(f"     {name}: {got} instead of {wanted}")
        time.sleep(max(0, pause - (time.monotonic() - started)))
    print(f"{len(sentences) - wrong - unanswered} of {len(sentences)} right, {unanswered} without an answer")
    return 1 if wrong or unanswered else 0


if __name__ == "__main__":
    sys.exit(main(Path(sys.argv[1]) if len(sys.argv) > 1 else None))
