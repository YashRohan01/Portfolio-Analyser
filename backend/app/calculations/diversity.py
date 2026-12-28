"""How well several investments spread money together. Each one is given as company to its part of the investment."""

from collections import Counter
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from itertools import combinations

from app.calculations.insights import overlap

type Companies = Mapping[str, float]


@dataclass(frozen=True)
class Pair:
    first: int  # places in the list that was given
    second: int
    share: float
    companies: int


def pairs(items: Sequence[Companies]) -> list[Pair]:
    """Every two investments that hold shares, the most alike first."""
    found = [
        Pair(a, b, overlap(items[a], items[b]), len(items[a].keys() & items[b].keys()))
        for a, b in combinations([place for place, item in enumerate(items) if item], 2)
    ]
    return sorted(found, key=lambda pair: -pair.share)


def average_overlap(found: Sequence[Pair], amounts: Sequence[float]) -> float | None:
    """The overlap of all pairs, where a pair with more money in both counts more."""
    weights = [amounts[pair.first] * amounts[pair.second] for pair in found]
    total = sum(weights)
    return sum(pair.share * weight for pair, weight in zip(found, weights, strict=True)) / total if total else None


def times_held(items: Sequence[Companies]) -> Counter[str]:
    """In how many of the investments each company is."""
    return Counter(company for item in items for company in item)


def only_here(item: Companies, held: Mapping[str, int]) -> float | None:
    """How much of an investment's money in shares is in companies that none of the others hold."""
    whole = sum(item.values())
    return sum(weight for company, weight in item.items() if held[company] == 1) / whole if whole else None


def weighted_score(parts: Sequence[tuple[int, float]]) -> int | None:
    """The average of scores, each with how much it counts."""
    whole = sum(weight for _, weight in parts)
    return round(sum(score * weight for score, weight in parts) / whole) if whole else None
