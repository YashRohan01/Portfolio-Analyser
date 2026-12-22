"""Matching payees by whole words, so "Ola" is not found inside "Cola"."""

import unicodedata
from collections.abc import Iterable


def plain(text: str | None) -> str:
    """Lower case words with single spaces: "SWIGGY*Instamart " becomes "swiggy instamart"."""
    text = unicodedata.normalize("NFKC", text or "").casefold().replace("'", "").replace("’", "")
    # Marks are kept because vowels in Hindi and other Indian scripts are marks, not letters
    return " ".join("".join(char if unicodedata.category(char)[0] in "LNM" else " " for char in text).split())


def contains(key: str, phrase: str) -> bool:
    """Whether the words of the phrase stand next to each other in the key. Both are plain already."""
    return bool(phrase) and f" {phrase} " in f" {key} "


def longest_match(key: str, phrases: Iterable[str]) -> str | None:
    """The most specific phrase wins, so "amazon fresh" beats "amazon"."""
    found = [phrase for phrase in phrases if (key == phrase if len(phrase) < 3 else contains(key, phrase))]
    return max(found, key=len, default=None)
