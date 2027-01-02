"""Which of the user's own things somebody means. Names are said loosely, so close ones count, but it never decides
between two that fit equally well: that is for the user."""

import re
from collections.abc import Callable, Sequence
from difflib import SequenceMatcher

from app.calculations.payees import plain
from app.services.fund_service import words_of

# Words that don't tell one thing from another
LOOSE = re.compile(
    r"(a|an|the|my|our|of|for|from|in|on|to|and|with|ones?|sips?|mutual|funds?|mf|plan|scheme|option|stocks?|shares?|"
    r"etfs?|payments?|recurring|accounts?|bank|subscription|bill|goal|loan|emi|card|deposit)"
)
CLOSE = 0.8


def _said(text: str) -> list[str]:
    words = words_of(plain(text))
    # "My home loan" and "the loan" have nothing else to go by
    return [word for word in words if not LOOSE.fullmatch(word)] or [
        word for word in words if word not in {"my", "the"}
    ]


def _has(word: str, words: list[str]) -> bool:
    if word in words or (len(word) >= 4 and word in "".join(words)):
        return True
    return len(word) >= 4 and any(SequenceMatcher(None, word, other).ratio() >= CLOSE for other in words)


def fitting[Item](name: str, items: Sequence[Item], text_of: Callable[[Item], str]) -> list[Item]:
    """The ones with every word of the name, or else with most of them."""
    said = _said(name)
    if not said:
        return []
    scores = []
    for item in items:
        words = words_of(plain(text_of(item)))
        scores.append(sum(_has(word, words) for word in said))
    best = max(scores, default=0)
    if best < len(said) and best * 2 <= len(said):
        return []
    found = [item for item, score in zip(items, scores, strict=True) if score == best]
    exact = [item for item in found if sorted(_said(text_of(item))) == sorted(said)]
    return exact or found
