"""Tries the sample sentences against the real models and says which details came out wrong.

    python -m scripts.try_voice                   the words go straight to NVIDIA's chat model
    python -m scripts.try_voice --company groq    the same with Groq's
    python -m scripts.try_voice --company gemini  and with Google's
    python -m scripts.try_voice --investments     SIPs, purchases and sales instead of money
    python -m scripts.try_voice --chat            what somebody asks for in the chat, such as higher SIPs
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

from app.clients import gemini_client, groq_client, nvidia_client
from app.core.config import BASE_DIR, settings
from app.core.errors import SourceUnavailable
from app.schemas.chat import HeardChat
from app.schemas.spoken_investments import HeardInvestment, InvestmentDraft
from app.schemas.voice import HeardSeveral
from app.services import chat_prompt, spoken_investments, voice_checks, voice_workflow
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
LONG_TIMEOUT = 60
COMPANIES = {
    "nvidia": (nvidia_client, settings.NVIDIA_REQUESTS_PER_MINUTE),
    "groq": (groq_client, 6),  # its free key also limits the words a minute
    "gemini": (gemini_client, settings.GEMINI_REQUESTS_PER_MINUTE),
}


def sentences(name: str) -> list[dict]:
    return json.loads((BASE_DIR / "tests" / name).read_text(encoding="utf-8"))


def differences(found: object, wanted: object, place: str = "") -> list[str]:
    """What was expected and isn't there. Fields the sentence says nothing about aren't compared."""
    if isinstance(wanted, dict) and isinstance(found, dict):
        return [line for key, value in wanted.items() for line in differences(found.get(key), value, f"{place} {key}")]
    if isinstance(wanted, list) and isinstance(found, list) and len(wanted) == len(found):
        pairs = enumerate(zip(found, wanted, strict=True), 1)
        return [line for number, (got, value) in pairs for line in differences(got, value, f"{place} {number}")]
    is_number = isinstance(wanted, int | float) and not isinstance(wanted, bool) and found is not None
    if (float(found) if is_number else found) == wanted:
        return []
    return [f"{place.strip()}: {found} instead of {wanted}"]


def as_written(draft: InvestmentDraft) -> dict:
    # Ids are only written for the browser, so the account is added as it is
    return {**draft.model_dump(mode="json", exclude={"account_id"}), "account_id": draft.account_id}


def try_investments(company: str, first: int) -> int:
    client, per_minute = COMPANIES[company]
    now = Situation("EXPENSE", ACCOUNTS, None, LAST_USED, TODAY)
    chosen = sentences("investment_sentences.json")[first - 1 :]
    right = 0
    for number, item in enumerate(chosen, first):
        started = time.monotonic()
        try:
            heard = client.extract(spoken_investments.instructions(now), item["say"], LONG_TIMEOUT, HeardInvestment)
        except SourceUnavailable:
            wrong = ["no answer"]
        else:
            draft = as_written(spoken_investments.check(heard, item["say"], now))
            draft["name"] = (draft["name"] or "").lower().replace("mid cap", "midcap")
            wrong = differences(draft, {key: value for key, value in item.items() if key not in ("say", "name")})
            if item["name"] not in draft["name"]:
                wrong.append(f"name: {draft['name']} instead of {item['name']}")
        right += not wrong
        print(f"{number:2} {'wrong' if wrong else 'right'} {time.monotonic() - started:4.1f}s  {item['say']}")
        for line in wrong:
            print(f"     {line}")
        time.sleep(max(0, 60 / per_minute - (time.monotonic() - started)))
    print(f"{right} of {len(chosen)} right")
    return 0 if right == len(chosen) else 1


def wrong_transactions(client, now: Situation, item: dict) -> list[str]:
    """Where a message tells several transactions, each has to come out with its amount and account."""
    if "paid" not in item:
        return []
    prompt = voice_workflow.instructions_for_several(now)
    try:
        found = client.extract(prompt, item["say"], LONG_TIMEOUT, HeardSeveral).transactions
    except SourceUnavailable:
        return ["no answer about the transactions"]
    drafts = voice_checks.check_each([(heard.words, heard) for heard in found], item["say"], now)
    names = {number: name for name, number in IDS.items()}
    got = [
        {"amount": draft.amount, "account": names.get(draft.account_id), "date": draft.entry_date.isoformat()}
        for draft in drafts
    ]
    return differences(got, item["paid"], "transaction")


def try_chat(company: str, first: int) -> int:
    client, per_minute = COMPANIES[company]
    now = Situation("EXPENSE", ACCOUNTS, None, LAST_USED, TODAY, has_button=False)
    chosen = sentences("chat_sentences.json")[first - 1 :]
    right = 0
    for number, item in enumerate(chosen, first):
        started = time.monotonic()
        try:
            heard = client.extract(chat_prompt.instructions(now), item["say"], LONG_TIMEOUT, HeardChat)
        except SourceUnavailable:
            wrong = ["no answer"]
        else:
            asks = heard.model_dump()["asks"]
            for ask in asks:
                ask |= {key: [name.lower() for name in ask[key]] for key in ("names", "but_not")}
            wrong = differences(asks, item["asks"]) + wrong_transactions(client, now, item)
        right += not wrong
        print(f"{number:2} {'wrong' if wrong else 'right'} {time.monotonic() - started:4.1f}s  {item['say']}")
        for line in wrong:
            print(f"     {line}")
        time.sleep(max(0, 60 / per_minute - (time.monotonic() - started)))
    print(f"{right} of {len(chosen)} right")
    return 0 if right == len(chosen) else 1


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
    samples = sentences("voice_sentences.json")
    pause = 60 * (2 if recordings else 1) / per_minute
    wrong = unanswered = 0
    for number, item in enumerate(samples[first - 1 :], first):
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
    total = len(samples) - first + 1
    print(f"{total - wrong - unanswered} of {total} right, {unanswered} without an answer")
    return 1 if wrong or unanswered else 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("recordings", type=Path, nargs="?")
    parser.add_argument("--company", choices=COMPANIES, default="nvidia")
    parser.add_argument("--from", type=int, default=1, dest="first")
    parser.add_argument("--investments", action="store_true")
    parser.add_argument("--chat", action="store_true")
    chosen = parser.parse_args()
    if chosen.chat:
        sys.exit(try_chat(chosen.company, chosen.first))
    if chosen.investments:
        sys.exit(try_investments(chosen.company, chosen.first))
    sys.exit(main(chosen.recordings, chosen.company, chosen.first))
