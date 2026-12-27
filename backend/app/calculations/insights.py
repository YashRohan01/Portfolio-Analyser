"""The figures behind the dashboard's insights. Each one is a plain formula, explained where it is defined."""

from collections.abc import Iterable, Mapping, Sequence
from itertools import combinations
from statistics import stdev

WEEKS_A_YEAR = 52
MIN_WEEKS = 26  # half a year; with less, one good or bad week decides the figure


def overlap(first: Mapping[str, float], second: Mapping[str, float]) -> float:
    """How much of two funds is the same: for each company, the smaller of its two weights, added up."""
    return sum(min(weight, second[key]) for key, weight in first.items() if key in second)


def overlaps(funds: Mapping[str, Mapping[str, float]]) -> list[tuple[str, str, float]]:
    """Every two funds with what they have in common, the most alike first."""
    pairs = [(a, b, overlap(funds[a], funds[b])) for a, b in combinations(funds, 2)]
    return sorted(pairs, key=lambda pair: -pair[2])


def effective_count(weights: Iterable[float]) -> float:
    """How many equally large companies would spread the money as well as these do: 1 / sum of squares."""
    weights = [weight for weight in weights if weight > 0]
    total = sum(weights)
    return total**2 / sum(weight**2 for weight in weights) if total else 0.0


def weekly_returns(values: Sequence[float], net_flows: Sequence[float]) -> list[float]:
    """The return of each week, without the money that was added or taken out.

    `net_flows[i]` is what went in between `values[i - 1]` and `values[i]`; the first one is not used.
    """
    result = []
    for before, after, flow in zip(values, values[1:], net_flows[1:], strict=False):
        base = before + max(flow, 0)
        if base > 0:
            result.append((after - before - flow) / base)
    return result


def yearly_volatility(returns: Sequence[float]) -> float | None:
    """How much a year's result typically differs from the average, as a ratio."""
    return stdev(returns) * WEEKS_A_YEAR**0.5 if len(returns) >= MIN_WEEKS else None


def deepest_fall(returns: Sequence[float]) -> float | None:
    """The largest drop from a high point to a later low point, as a positive ratio."""
    if len(returns) < MIN_WEEKS:
        return None
    level = high = 1.0
    worst = 0.0
    for change in returns:
        level *= 1 + change
        high = max(high, level)
        worst = max(worst, 1 - level / high)
    return worst


def risk_level(volatility: float) -> str:
    """Rough bands: deposits and debt funds are below 5%, large companies around 15%, small ones above 20%."""
    if volatility < 0.05:
        return "LOW"
    if volatility < 0.15:
        return "MODERATE"
    return "HIGH" if volatility < 0.22 else "VERY_HIGH"


def score_between(value: float, worst: float, best: float) -> int:
    """0 at `worst` or beyond, 100 at `best` or beyond, and evenly spaced in between."""
    return round(100 * min(1.0, max(0.0, (value - worst) / (best - worst))))
