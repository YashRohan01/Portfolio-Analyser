"""Yearly interest rates (in percent) that the government or EPFO sets, and the day each one began.

Rates of new certificates and deposits are fixed when they are bought. PPF, EPF and Sukanya Samriddhi
follow the changes. Add a line here when a new rate is announced. Checked for October to December 2026.
"""

from datetime import date
from decimal import Decimal


def _table(*rows: tuple[int, int, str]) -> list[tuple[date, Decimal]]:
    return [(date(year, month, 1), Decimal(rate)) for year, month, rate in rows]


PPF = _table(
    (1986, 4, "12"), (2000, 1, "11"), (2001, 3, "9.5"), (2002, 3, "9"), (2003, 3, "8"), (2011, 12, "8.6"),
    (2012, 4, "8.8"), (2013, 4, "8.7"), (2016, 4, "8.1"), (2016, 10, "8"), (2017, 4, "7.9"), (2017, 7, "7.8"),
    (2018, 1, "7.6"), (2018, 10, "8"), (2019, 7, "7.9"), (2020, 4, "7.1"),
)  # fmt: skip
EPF = _table(
    (1989, 4, "12"), (2000, 4, "11"), (2001, 4, "9.5"), (2003, 4, "9.05"), (2004, 4, "9.5"), (2005, 4, "8.5"),
    (2010, 4, "9.5"), (2011, 4, "8.25"), (2012, 4, "8.5"), (2013, 4, "8.75"), (2015, 4, "8.8"), (2016, 4, "8.65"),
    (2017, 4, "8.55"), (2018, 4, "8.65"), (2019, 4, "8.5"), (2021, 4, "8.1"), (2022, 4, "8.15"), (2023, 4, "8.25"),
)  # fmt: skip
SUKANYA = _table(
    (2014, 4, "9.1"), (2015, 4, "9.2"), (2016, 4, "8.6"), (2016, 10, "8.5"), (2017, 4, "8.4"), (2017, 7, "8.3"),
    (2018, 1, "8.1"), (2018, 10, "8.5"), (2019, 7, "8.4"), (2020, 4, "7.6"), (2023, 4, "8"), (2024, 1, "8.2"),
)  # fmt: skip

# Fixed on the day of purchase. The form suggests them and the user can type another.
NSC = _table((2020, 4, "6.8"), (2023, 1, "7"), (2023, 4, "7.7"))
KVP = _table((2020, 4, "6.9"), (2022, 10, "7"), (2023, 1, "7.2"), (2023, 4, "7.5"))
SENIOR_CITIZEN = _table((2020, 4, "7.4"), (2022, 10, "7.6"), (2023, 1, "8"), (2023, 4, "8.2"))
MONTHLY_INCOME = _table((2020, 4, "6.6"), (2022, 10, "6.7"), (2023, 1, "7.1"), (2023, 4, "7.4"))
POST_OFFICE_RD = _table((2020, 4, "5.8"), (2023, 4, "6.2"), (2023, 7, "6.5"), (2023, 10, "6.7"))

# NSC rate plus 0.35, set again every January and July
RBI_FLOATING = _table((2020, 7, "7.15"), (2023, 1, "7.35"), (2023, 7, "8.05"))
