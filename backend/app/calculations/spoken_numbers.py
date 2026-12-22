"""Which amounts were said: "₹1,500", "1.5k", "three fifty" and "two and a half lakh" all count.

The AI fills in the amount, and this checks it against the words, so a made-up amount is noticed.
"""

import re
from decimal import Decimal

SMALL_WORDS = """zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen
sixteen seventeen eighteen nineteen"""
TENS_WORDS = "twenty thirty forty fifty sixty seventy eighty ninety"
SMALL = {word: Decimal(value) for value, word in enumerate(SMALL_WORDS.split())}
TENS = {word: Decimal(value * 10) for value, word in enumerate(TENS_WORDS.split(), 2)}
TENS["fourty"] = Decimal(40)
MULTIPLIERS = {
    **dict.fromkeys(["thousand", "thousands", "k", "hazar", "hazaar"], Decimal(1000)),
    **dict.fromkeys(["lakh", "lakhs", "lac", "lacs"], Decimal(100_000)),
    **dict.fromkeys(["crore", "crores", "cr"], Decimal(10_000_000)),
}
HUNDREDS = {"hundred", "hundreds"}
HALF = Decimal("0.5")
PAISE = {"paise", "paisa"}
RUPEES = {"rupees", "rupee", "rs", "inr"}

# Times, percentages and dates such as "5th" are not amounts
NOT_AMOUNTS = re.compile(r"\b\d+(?::\d+|(?:st|nd|rd|th)\b|(?:\.\d+)?\s*(?:%|percent\b))")
TOKEN = re.compile(r"\d+(?:\.\d+)?|[^\W\d_]+")


class _Number:
    """One number, built up word by word."""

    def __init__(self) -> None:
        self.total = Decimal(0)  # what came before the last thousand, lakh or crore
        self.current: Decimal | None = None
        self.started = False

    def add(self, value: Decimal, is_digits: bool) -> bool:
        """Whether the value still belongs to this number."""
        now = self.current
        if now is None:
            self.current = value
        elif now >= 100 and now % 100 == 0 and value < 100 and not is_digits:
            self.current = now + value  # four hundred | fifty
        elif 0 < now < 100 and 10 <= value < 100 and not is_digits:
            self.current = now * 100 + value  # three | fifty
        else:
            return False
        self.started = True
        return True

    def multiply(self, by: Decimal) -> None:
        self.total += (1 if self.current is None else self.current) * by
        self.current = None
        self.started = True

    def hundred(self) -> None:
        self.current = (self.current or Decimal(1)) * 100
        self.started = True

    @property
    def value(self) -> Decimal:
        return self.total + (self.current or 0)


def spoken_numbers(text: str) -> set[Decimal]:
    text = NOT_AMOUNTS.sub(" ; ", text.lower())
    text = re.sub(r"(?<=\d),(?=\d)", "", text).replace("rs.", "rs ")
    tokens = [match.group() for match in TOKEN.finditer(text)]
    result: set[Decimal] = set()
    number, last = _Number(), None  # last = the number before, which may get paise

    def finish() -> None:
        nonlocal number, last
        if number.started:
            last = number.value
            result.add(last)
        number = _Number()

    i = 0
    while i < len(tokens):
        token = tokens[i]
        after = tokens[i + 1 : i + 4]
        if token[0].isdigit() or token in SMALL or token in TENS:
            is_digits = token[0].isdigit()
            if is_digits:
                value = Decimal(token)
            else:
                value = SMALL.get(token, TENS.get(token))
                if token in TENS and after and 0 < SMALL.get(after[0], 0) < 10:  # twenty | five
                    value += SMALL[after[0]]
                    i += 1
            if tokens[i + 1 : i + 2] == ["point"]:
                decimals = ""
                i += 1
                while i + 1 < len(tokens) and 0 <= SMALL.get(tokens[i + 1], 10) < 10:
                    decimals += str(SMALL[tokens[i + 1]])
                    i += 1
                value += Decimal(f"0.{decimals or 0}")
            if not number.add(value, is_digits):
                finish()
                number.add(value, is_digits)
        elif token in HUNDREDS:
            number.hundred()
        elif token in MULTIPLIERS and (number.started or tokens[max(0, i - 1)] in {"a", "an"}):
            number.multiply(MULTIPLIERS[token])
        elif token == "and" and after[:2] == ["a", "half"] and number.started:
            number.current = (number.current or 0) + HALF
            i += 2
        elif token == "half" and after[:1] and (after[0] in MULTIPLIERS or after[:1] in (["a"], ["an"])):
            finish()
            number.add(HALF, True)
        elif token == "and" and number.started and after and (after[0] in SMALL or after[0] in TENS):
            pass  # four hundred and fifty
        elif token in {"a", "an"} and number.current == HALF:
            pass  # half a lakh
        elif token in PAISE and number.started:
            result.add((last or 0) + number.value / 100)
            number = _Number()
        elif not (token in RUPEES and not number.started):
            finish()
        i += 1
    finish()
    return {value for value in result if value > 0}
