"""Tries the sample sentences against the real models and says which details came out wrong.

    python -m scripts.try_voice                   the words go straight to NVIDIA's chat model
    python -m scripts.try_voice --company groq    the same with Groq's
    python -m scripts.try_voice --from 61         only the sentences from number 61
    python -m scripts.try_voice recordings        also speech to text, from recordings/1.wav, recordings/2.wav and so on

It asks one company once for each sentence, without the tries and the fallback of the app, to see how
good its models are. It uses the keys from .env and made-up accounts. It reads and changes nothing in the database.
"""

import argparse
import json
import sys
import time
from datetime import date
from pathlib import Path

from app.clients import groq_client, nvidia_client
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
TIMEOUT = 30
COMPANIES = {
    "nvidia": (nvidia_client, settings.NVIDIA_REQUESTS_PER_MINUTE),
    "groq": (groq_client, 6),  # its free key also limits the words a minute
}


def expected(item: dict) -> dict:
    return {
        "kind": item["kind"],
        "amount": float(item["amount"]),
        "payee": item["payee"] and item["payee"].lower(),
        "account": IDS.get(item["account"], LAST_USED),
        "to_account": IDS.get(item["to_account"]),
        "date": item["date"] or TODAY.isoformat(),
    }


def main(recordings: Path | None, company: str = "nvidia", first: int = 1) -> int:
    client, per_minute = COMPANIES[company]
    sentences = json.loads((BASE_DIR / "tests" / "voice_sentences.json").read_text(encoding="utf-8"))
    pause = 60 * (2 if recordings else 1) / per_minute
    wrong = unanswered = 0
    for number, item in enumerate(sentences[first - 1 :], first):
        started = time.monotonic()
        now = Situation(item["button"], ACCOUNTS, None, LAST_USED, TODAY)
        try:
            words = item["say"]
            if recordings:
                words = client.transcribe((recordings / f"{number}.wav").read_bytes(), TIMEOUT)
            draft = voice_checks.check(client.extract(voice_workflow.instructions(now), words, TIMEOUT), words, now)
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
    total = len(sentences) - first + 1
    print(f"{total - wrong - unanswered} of {total} right, {unanswered} without an answer")
    return 1 if wrong or unanswered else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("recordings", type=Path, nargs="?")
    parser.add_argument("--company", choices=COMPANIES, default="nvidia")
    parser.add_argument("--from", type=int, default=1, dest="first")
    chosen = parser.parse_args()
    sys.exit(main(chosen.recordings, chosen.company, chosen.first))
