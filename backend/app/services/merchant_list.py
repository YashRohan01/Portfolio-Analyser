"""The built-in categories, and the merchants and words that belong to each. Add new merchants here.

Names are matched as whole words. A name of one or two letters, such as "Vi", has to be the whole payee.
"""

from dataclasses import dataclass

from app.calculations.payees import plain

EXPENSE = "EXPENSE"
INCOME = "INCOME"


@dataclass(frozen=True)
class BuiltIn:
    key: str
    name: str
    merchants: tuple[str, ...] = ()
    words: tuple[str, ...] = ()  # what the payment was for, tried after every merchant
    kind: str = EXPENSE


BUILT_IN = (
    BuiltIn(
        "FOOD",
        "Restaurants and food delivery",
        ("Swiggy", "Zomato", "EatSure", "Domino's", "McDonald's", "KFC", "Starbucks", "Pizza Hut", "Burger King"),
        ("restaurant", "cafe", "lunch", "dinner", "breakfast", "snacks", "tea", "coffee", "bakery", "biryani"),
    ),
    BuiltIn(
        "GROCERIES",
        "Groceries",
        (
            "Instamart",
            "Blinkit",
            "Zepto",
            "BigBasket",
            "Big Basket",
            "BBNow",
            "DMart",
            "D Mart",
            "JioMart",
            "Jio Mart",
            "Amazon Fresh",
            "Flipkart Minutes",
            "Reliance Fresh",
            "More Supermarket",
        ),
        ("grocery", "groceries", "vegetables", "fruits", "milk", "kirana", "supermarket"),
    ),
    BuiltIn(
        "TRANSPORT",
        "Transport and fuel",
        (
            "Uber",
            "Ola",
            "Rapido",
            "Namma Yatri",
            "FASTag",
            "Indian Oil",
            "IOCL",
            "HP",
            "HPCL",
            "HP Petrol",
            "Hindustan Petroleum",
            "Bharat Petroleum",
            "BPCL",
            "Shell",
            "Nayara",
        ),
        ("petrol", "diesel", "fuel", "auto", "taxi", "cab", "metro", "bus", "parking", "toll"),
    ),
    BuiltIn(
        "TRAVEL",
        "Travel",
        (
            "IRCTC",
            "MakeMyTrip",
            "Make My Trip",
            "Goibibo",
            "redBus",
            "IndiGo",
            "Air India",
            "Akasa Air",
            "OYO",
            "Airbnb",
            "Cleartrip",
            "ixigo",
        ),
        ("flight", "hotel", "train ticket", "holiday"),
    ),
    BuiltIn(
        "SHOPPING",
        "Shopping",
        ("Amazon", "Flipkart", "Myntra", "Ajio", "Meesho", "Nykaa", "Croma", "Reliance Digital", "Decathlon", "IKEA"),
        ("clothes", "shoes", "shopping"),
    ),
    BuiltIn(
        "BILLS",
        "Bills and recharges",
        (
            "Airtel",
            "Jio",
            "Vi",
            "Vodafone",
            "BSNL",
            "BESCOM",
            "Tata Power",
            "Adani Electricity",
            "ACT Fibernet",
            "Indane",
            "Bharat Gas",
            "HP Gas",
            "Mahanagar Gas",
            "Indraprastha Gas",
            "Tata Play",
        ),
        ("electricity", "water bill", "gas bill", "gas cylinder", "broadband", "wifi", "recharge", "phone bill"),
    ),
    BuiltIn(
        "ENTERTAINMENT",
        "Entertainment",
        ("Netflix", "JioHotstar", "Hotstar", "Spotify", "BookMyShow", "PVR", "INOX", "Prime Video", "YouTube Premium"),
        ("movie", "movies", "concert", "game"),
    ),
    BuiltIn(
        "HEALTH",
        "Health",
        ("Apollo", "PharmEasy", "Tata 1mg", "1mg", "Netmeds", "Practo", "Cult.fit", "Cultfit", "MedPlus"),
        ("medicine", "medicines", "doctor", "hospital", "pharmacy", "chemist", "gym", "dentist"),
    ),
    BuiltIn(
        "HOME",
        "Home",
        ("Urban Company", "NoBroker"),
        ("rent", "maid", "maintenance", "plumber", "electrician", "furniture"),
    ),
    BuiltIn("EDUCATION", "Education", ("Udemy", "Coursera"), ("school fees", "college fees", "tuition", "books")),
    BuiltIn("INSURANCE", "Insurance", ("LIC", "Policybazaar", "Star Health", "Acko"), ("insurance", "premium")),
    BuiltIn("TAXES", "Taxes", (), ("income tax", "property tax", "tax", "challan")),
    BuiltIn("GIFTS", "Gifts and donations", (), ("gift", "donation", "charity")),
    BuiltIn("LOANS", "Loan repayments", (), ("emi", "loan")),
    BuiltIn("CASH", "Cash", (), ("atm", "cash")),
    BuiltIn("OTHER", "Other"),
    BuiltIn("SALARY", "Salary", (), ("salary", "stipend", "payroll"), INCOME),
    BuiltIn("INTEREST", "Interest and dividends", (), ("interest", "dividend"), INCOME),
    BuiltIn("REFUND", "Refunds and cashback", (), ("refund", "cashback"), INCOME),
    BuiltIn("OTHER_INCOME", "Other income", kind=INCOME),
)

MERCHANTS = {plain(name): item.key for item in BUILT_IN for name in item.merchants}
WORDS = {kind: {plain(word): item.key for item in BUILT_IN if item.kind == kind for word in item.words}
         for kind in (EXPENSE, INCOME)}  # fmt: skip
