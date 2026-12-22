"""Rupees in a sentence, grouped the Indian way: ₹3,200 or ₹1,25,000.50."""

from decimal import Decimal


def rupees(amount: Decimal) -> str:
    whole, _, paise = format(abs(amount).quantize(Decimal("0.01")), "f").partition(".")
    head, tail = whole[:-3], whole[-3:]
    groups = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    text = ",".join([*groups, tail]) + (f".{paise}" if paise != "00" else "")
    return f"{'−' if amount < 0 else ''}₹{text}"
