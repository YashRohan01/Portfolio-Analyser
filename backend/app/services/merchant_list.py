"""The built-in categories and subcategories, and the merchants and words that belong to each. Add new ones here.

Expenses and income share all of them. The `kind` only says which payments the words of a category are looked for in,
so that "rent" is a home expense when it is paid, and rental income when it comes in.

This list can be changed at any time, and everybody's own categories follow by themselves. A key is what ties a line
here to the category every user already has:
- A new line appears for everybody. Past payments that were only in its main category move into it where they fit.
- To rename a line, keep its key and put the old name in `was`. Whoever gave it their own name keeps that.
- To put a line under another category, move it here. Its payments go with it.
- To take a line away, say in REPLACED which one gets its payments. Its row stays in the database, but nobody sees it.

A merchant or word can stand in several categories, such as a cab in Transport and in Party. The first one here counts,
unless the payment names another ("to the party"), and the user can switch with one tap.

Names are matched as whole words. A name of one or two letters, such as "Vi", has to be the whole payee.
"""

from collections.abc import Iterable
from dataclasses import dataclass

from app.calculations.payees import longest_match, plain

EXPENSE = "EXPENSE"
INCOME = "INCOME"
CARD_PAYMENT = "CARD_PAYMENT"  # paying a card back is not spending: what was bought with it is (spending_service)


@dataclass(frozen=True)
class BuiltIn:
    key: str
    name: str
    merchants: tuple[str, ...] = ()
    words: tuple[str, ...] = ()  # what the payment was for, tried after every merchant
    parts: tuple["BuiltIn", ...] = ()  # its subcategories
    kind: str = EXPENSE  # subcategories follow their main category
    was: tuple[str, ...] = ()  # the names it had before


# What fits more than one category
CAB_APPS = ("Uber", "Ola", "Rapido", "Namma Yatri", "BluSmart")
CAB_WORDS = ("auto", "autorickshaw", "rickshaw", "taxi", "cab")
ALCOHOL_SHOPS = ("Living Liquidz",)
ALCOHOL_WORDS = ("alcohol", "beer", "wine", "wines", "liquor", "whisky")
BAR_WORDS = ("bar", "pub", "brewery")
TOBACCO_WORDS = ("tobacco", "cigarette", "cigarettes", "cigar", "hookah", "paan", "vape")
PHARMACIES = ("PharmEasy", "Tata 1mg", "1mg", "Netmeds", "MedPlus", "Apollo Pharmacy")
PHARMACY_WORDS = ("medicine", "medicines", "pharmacy", "chemist")
BEAUTY_SHOPS = ("Nykaa", "Purplle")
BEAUTY_WORDS = ("cosmetics", "makeup", "skin care")
CHILDRENS_SHOPS = ("FirstCry", "Hamleys")
CLOUD_APPS = ("iCloud", "Google One", "Microsoft 365")
STREAMING_APPS = (
    "Netflix", "JioHotstar", "Hotstar", "Spotify", "Prime Video", "YouTube Premium", "SonyLIV", "ZEE5",
)  # fmt: skip
PET_SHOPS = ("Supertails", "Heads Up For Tails")

# fmt: off
BUILT_IN = (
    BuiltIn("FOOD", "Restaurants and food delivery", parts=(
        BuiltIn("FOOD_DELIVERY", "Food delivery", ("Swiggy", "Zomato", "EatSure"), ("food delivery",)),
        BuiltIn("EATING_OUT", "Eating out", (
            "Domino's", "McDonald's", "KFC", "Pizza Hut", "Burger King", "Subway", "Haldiram's", "Barbeque Nation",
        ), ("restaurant", "lunch", "dinner", "breakfast", "biryani", "canteen")),
        BuiltIn("SWEETS", "Sweets and bakery", (), ("bakery", "sweets", "mithai", "cake", "ice cream")),
    )),
    BuiltIn("BAR_CAFE", "Bar and cafe", parts=(
        BuiltIn("CAFES", "Cafes, tea and snacks", (
            "Starbucks", "Third Wave", "Blue Tokai", "Cafe Coffee Day", "Chaayos", "Chai Point",
        ), ("cafe", "snacks", "tea", "chai", "coffee", "juice", "samosa")),
        BuiltIn("BARS", "Bar", (), BAR_WORDS, was=("Bars and alcohol", "Bars and pubs")),
        BuiltIn("ALCOHOL", "Alcohol", ALCOHOL_SHOPS, ALCOHOL_WORDS),
        BuiltIn("TOBACCO", "Tobacco", (), TOBACCO_WORDS),
    )),
    BuiltIn("HOME", "Home", parts=(
        BuiltIn("GROCERIES", "Groceries", (
            "Instamart", "Blinkit", "Zepto", "BBNow", "Flipkart Minutes", "BigBasket", "Big Basket", "DMart", "D Mart",
            "JioMart", "Jio Mart", "Amazon Fresh", "Reliance Fresh", "Reliance Smart", "More Supermarket",
            "Star Bazaar", "Spencer's", "Country Delight", "Milkbasket", "Nandini", "Mother Dairy", "Amul", "Licious",
            "FreshToHome",
        ), (
            "grocery", "groceries", "supermarket", "kirana", "provision store", "vegetables", "vegetable", "fruits",
            "fruit", "sabzi", "milk", "curd", "paneer", "dairy", "chicken", "mutton", "fish", "eggs", "meat",
            "detergent", "cleaning supplies", "toiletries",
        )),
        BuiltIn("RENT", "Rent", ("NoBroker",), ("rent",)),
        BuiltIn("ENERGY", "Energy and utilities", (
            "BESCOM", "Tata Power", "Adani Electricity", "MSEDCL", "Indane", "Bharat Gas", "HP Gas", "Mahanagar Gas",
            "Indraprastha Gas",
        ), ("electricity", "water bill", "water tanker", "water can", "gas bill", "gas cylinder")),
        BuiltIn("REPAIRS", "Maintenance and repairs", ("MyGate", "NoBrokerHood"), (
            "maintenance", "society", "plumber", "electrician", "carpenter", "painter", "repair", "pest control",
        ), was=("Repairs and services",)),
        BuiltIn("HOUSE_HELP", "Services", ("Urban Company",), (
            "maid", "cook", "driver", "gardener", "watchman", "house cleaning",
        ), was=("House help",)),
        BuiltIn("HOME_LOAN", "Mortgage", (), ("home loan", "mortgage"), was=("Home loan",)),
        BuiltIn("PROPERTY_INSURANCE", "Property insurance", (), (
            "home insurance", "house insurance", "property insurance",
        )),
    )),
    BuiltIn("SHOPPING", "Shopping", ("Amazon", "Flipkart", "Meesho"), ("shopping",), (
        BuiltIn("CLOTHES", "Clothes and shoes", (
            "Myntra", "Ajio", "Zara", "H&M", "Westside", "Zudio", "Max Fashion", "Bata",
        ), ("clothes", "shirt", "shirts", "jeans", "saree", "shoes", "tailor")),
        BuiltIn("DRUGSTORE", "Drugstore and chemist", PHARMACIES, PHARMACY_WORDS),
        BuiltIn("ELECTRONICS", "Electronics", ("Croma", "Reliance Digital", "Vijay Sales"), (
            "mobile phone", "laptop", "headphones", "charger", "electronics",
        ), was=("Phones and electronics",)),
        BuiltIn("ACCESSORIES", "Accessories", (), ("handbag", "backpack", "sunglasses", "accessories"),
            was=("Bags and accessories",)),
        BuiltIn("FREE_TIME", "Free time", ("Decathlon",), ("sports shop", "board game", "camping gear")),
        BuiltIn("SHOPPING_GIFTS", "Gifts", ("Ferns N Petals", "Archies"), ("gift", "gifts")),
        BuiltIn("HEALTH_BEAUTY", "Health and beauty", BEAUTY_SHOPS, BEAUTY_WORDS),
        BuiltIn("HOME_GARDEN", "Home and garden", ("IKEA", "Pepperfry", "Home Centre"), (
            "furniture", "curtains", "fridge", "washing machine", "microwave", "appliance", "plants", "nursery plants",
        )),
        BuiltIn("JEWELLERY", "Jewels", ("Tanishq", "Titan", "CaratLane"), ("jewellery", "jewels", "wristwatch"),
            was=("Jewellery and watches",)),
        BuiltIn("KIDS", "Kids", CHILDRENS_SHOPS, ("toy", "toys", "diapers")),
        BuiltIn("PET_SHOPPING", "Pets and animals", PET_SHOPS, ("dog food", "cat food")),
        BuiltIn("STATIONERY", "Stationery and tools", (), ("stationery", "tools", "hardware store")),
    )),
    BuiltIn("TRANSPORT", "Transport", was=("Transport and fuel",), parts=(
        BuiltIn("CABS", "Cab", CAB_APPS, CAB_WORDS, was=("Cabs, autos and bike taxis",)),
        BuiltIn("PUBLIC_TRANSPORT", "Metro, bus and local train", ("DMRC", "BMRCL", "BMTC"), (
            "metro", "bus", "local train",
        )),
    )),
    BuiltIn("VEHICLE", "Vehicle", parts=(
        BuiltIn("FUEL", "Fuel", (
            "Indian Oil", "IOCL", "HP", "HPCL", "HP Petrol", "Hindustan Petroleum", "Bharat Petroleum", "BPCL",
            "Shell", "Nayara",
        ), ("petrol", "diesel", "fuel", "cng", "ev charging"), was=("Fuel and charging",)),
        BuiltIn("LEASING", "Leasing", (), ("car lease", "vehicle lease", "leasing")),
        BuiltIn("PARKING_TOLLS", "Parking", ("FASTag",), ("parking", "toll"), was=("Parking and tolls",)),
        BuiltIn("VEHICLE_RENTAL", "Rentals", ("Zoomcar", "Revv", "Royal Brothers"), (
            "car rental", "bike rental", "scooter rental",
        )),
        BuiltIn("VEHICLE_INSURANCE", "Vehicle insurance", (), ("car insurance", "bike insurance", "vehicle insurance")),
        BuiltIn("VEHICLE_CARE", "Vehicle maintenance", ("GoMechanic",), (
            "car service", "bike service", "car wash", "puncture", "tyre", "tyres", "mechanic",
        ), was=("Vehicle service and repairs",)),
    )),
    BuiltIn("PARTY", "Party", words=("party", "birthday"), parts=(
        BuiltIn("PARTY_ALCOHOL", "Alcohol", ALCOHOL_SHOPS, ALCOHOL_WORDS),
        BuiltIn("PARTY_CIGARETTES", "Cigarettes", (), TOBACCO_WORDS),
        BuiltIn("PARTY_CABS", "Cab", CAB_APPS, CAB_WORDS, was=("Cabs, autos and bike taxis",)),
        BuiltIn("PARTY_BAR", "Bar", (), BAR_WORDS),
        BuiltIn("PARTY_FOOD", "Food and drinks", (), ("party food", "party snacks", "party drinks", "caterer")),
        BuiltIn("PARTY_ENTRY", "Venue and entry", (), ("party hall", "banquet", "nightclub")),
        BuiltIn("PARTY_SUPPLIES", "Decorations", (), ("balloons", "decorations", "party supplies")),
    )),
    BuiltIn("TRAVEL", "Travel", (
        "MakeMyTrip", "Make My Trip", "Goibibo", "Cleartrip", "ixigo", "EaseMyTrip", "Yatra",
    ), parts=(
        BuiltIn("FLIGHTS", "Flights", ("IndiGo", "Air India", "Akasa Air", "SpiceJet"), ("flight", "flights")),
        BuiltIn("TRAINS", "Trains", ("IRCTC",), ("train ticket", "train tickets")),
        BuiltIn("INTERCITY_BUS", "Buses between cities", ("redBus", "AbhiBus", "KSRTC"), ("bus ticket", "bus tickets")),
        BuiltIn("STAYS", "Hotels and stays", ("OYO", "Airbnb", "Booking.com", "Agoda"), (
            "hotel", "hostel", "homestay",
        )),
        BuiltIn("HOLIDAYS", "Tours and sightseeing", (), ("holiday", "tour", "sightseeing", "entry ticket")),
        BuiltIn("VISA", "Visa and passport", (), ("visa fee", "visa fees", "passport")),
    )),
    BuiltIn("BILLS", "Bills and recharges", parts=(
        BuiltIn("MOBILE", "Mobile", ("Airtel", "Jio", "Vi", "Vodafone", "BSNL"), (
            "recharge", "phone bill", "mobile bill",
        )),
        BuiltIn("INTERNET", "Internet", ("ACT Fibernet", "Hathway", "JioFiber", "Airtel Xstream"), (
            "broadband", "wifi", "internet",
        )),
        BuiltIn("TV", "TV and DTH", ("Tata Play", "Dish TV"), ("dth", "cable tv")),
        BuiltIn("SOFTWARE", "Apps and cloud storage", CLOUD_APPS, ("app subscription",)),
    )),
    BuiltIn("ENTERTAINMENT", "Entertainment", parts=(
        BuiltIn("STREAMING", "Streaming and music", STREAMING_APPS),
        BuiltIn("MOVIES", "Movies", ("BookMyShow", "PVR", "INOX", "Cinepolis"), ("movie", "movies")),
        BuiltIn("EVENTS", "Concerts and events", (), ("concert", "event ticket", "match ticket")),
        BuiltIn("GAMES", "Games", ("Steam", "PlayStation"), ("game", "games")),
        BuiltIn("HOBBIES", "Hobbies and clubs", (), ("hobby", "club")),
    )),
    BuiltIn("SUBSCRIPTIONS", "Subscriptions", words=("subscription", "subscriptions"), parts=(
        BuiltIn("SUB_AI", "AI tools", (
            "Anthropic", "Claude", "OpenAI", "ChatGPT", "Cursor", "Perplexity", "Midjourney", "GitHub Copilot",
        ), ("ai subscription",)),
        BuiltIn("SUB_APPS", "Apps and cloud storage", CLOUD_APPS),
        BuiltIn("SUB_STREAMING", "Streaming and music", STREAMING_APPS),
        BuiltIn("SUB_NEWS", "News and magazines", (), ("newspaper", "magazine")),
        BuiltIn("SUB_MEMBERSHIPS", "Memberships", (), ("membership",)),
    )),
    BuiltIn("CARD_PAYMENT", "Credit card payment", ("CRED",), (
        "credit card payment", "credit card bill", "card payment", "card bill",
    )),
    BuiltIn("HEALTH", "Health", ("Apollo", "Practo"), parts=(
        BuiltIn("DOCTOR", "Doctor", (), ("doctor", "clinic", "consultation")),
        BuiltIn("MEDICINES", "Medicines", PHARMACIES, PHARMACY_WORDS),
        BuiltIn("TESTS", "Tests and scans", ("Thyrocare", "Dr Lal PathLabs"), ("blood test", "mri", "x ray")),
        BuiltIn("HOSPITAL", "Hospital", (), ("hospital", "surgery")),
        BuiltIn("DENTAL_EYES", "Dentist and eye care", ("Lenskart",), ("dentist", "spectacles", "eye test")),
        BuiltIn("FITNESS", "Gym and fitness", ("Cult.fit", "Cultfit"), ("gym", "yoga", "swimming")),
    )),
    BuiltIn("PERSONAL_CARE", "Personal care", parts=(
        BuiltIn("SALON", "Salon and haircut", ("Lakme Salon", "Urban Company"), (
            "salon", "haircut", "barber", "parlour", "spa",
        )),
        BuiltIn("COSMETICS", "Cosmetics and skin care", BEAUTY_SHOPS, BEAUTY_WORDS),
        BuiltIn("LAUNDRY", "Laundry and ironing", (), ("laundry", "dry cleaning", "ironing", "dhobi")),
    )),
    BuiltIn("FAMILY", "Children and family", parts=(
        BuiltIn("BABY", "Baby and child care", ("FirstCry",), ("diapers", "daycare", "creche", "babysitter")),
        BuiltIn("TOYS", "Toys and activities", ("Hamleys",), ("toy", "toys")),
        BuiltIn("POCKET_MONEY", "Pocket money", (), ("pocket money",)),
        BuiltIn("FAMILY_SUPPORT", "Money sent to family", (), ("sent home", "for parents")),
    )),
    BuiltIn("PETS", "Pets", parts=(
        BuiltIn("PET_FOOD", "Pet food and supplies", PET_SHOPS, ("dog food", "cat food")),
        BuiltIn("VET", "Vet and grooming", (), ("vet", "pet grooming")),
    )),
    BuiltIn("EDUCATION", "Education", parts=(
        BuiltIn("SCHOOL", "School and college fees", (), ("school fees", "college fees", "hostel fees")),
        BuiltIn("TUITION", "Tuition and coaching", (), ("tuition", "coaching")),
        BuiltIn("COURSES", "Online courses", ("Udemy", "Coursera"), ("online course",)),
        BuiltIn("BOOKS", "Books and stationery", ("Kindle",), ("books", "book", "stationery")),
        BuiltIn("EXAMS", "Exam fees", (), ("exam fee", "exam fees")),
    )),
    BuiltIn("INSURANCE", "Insurance", ("Policybazaar", "Acko"), ("insurance", "premium"), (
        BuiltIn("LIFE_INSURANCE", "Life insurance", ("LIC",), ("life insurance", "term insurance")),
        BuiltIn("HEALTH_INSURANCE", "Health insurance", ("Star Health", "Niva Bupa"), ("health insurance",)),
        BuiltIn("OTHER_INSURANCE", "Travel and other insurance", (), ("travel insurance", "phone insurance"),
            was=("Home and travel insurance",)),
    )),
    BuiltIn("TAXES", "Taxes", words=("tax", "challan"), parts=(
        BuiltIn("INCOME_TAX", "Income tax", (), ("income tax", "advance tax")),
        BuiltIn("PROPERTY_TAX", "Property tax", (), ("property tax",)),
        BuiltIn("GST", "GST and professional tax", (), ("gst", "professional tax")),
        BuiltIn("FINES", "Fines and government fees", (), ("traffic challan", "traffic fine", "stamp duty")),
    )),
    BuiltIn("GIFTS", "Gifts and donations", parts=(
        BuiltIn("GIFT", "Gifts", (), ("gift", "gifts")),
        BuiltIn("DONATION", "Donations", (), ("donation", "charity")),
        BuiltIn("FESTIVALS", "Festivals and weddings", (), ("diwali", "wedding", "festival", "rakhi", "shagun")),
        BuiltIn("RELIGIOUS", "Religious", (), ("temple", "puja", "mosque", "church", "gurudwara")),
    )),
    BuiltIn("LOANS", "Loan repayments", words=("emi", "loan"), parts=(
        BuiltIn("VEHICLE_LOAN", "Vehicle loan", (), ("car loan", "bike loan")),
        BuiltIn("PERSONAL_LOAN", "Personal loan", (), ("personal loan",)),
        BuiltIn("EDUCATION_LOAN", "Education loan", (), ("education loan",)),
        BuiltIn("PRODUCT_EMI", "EMI on a purchase", ("Bajaj Finance", "Bajaj Finserv"), ("phone emi", "card emi")),
    )),
    BuiltIn("FEES", "Fees and charges", parts=(
        BuiltIn("BANK_FEES", "Bank charges", (), ("bank charge", "bank charges", "sms charges")),
        BuiltIn("CARD_FEES", "Card fees and interest", (), ("annual fee", "card fee", "finance charge")),
        BuiltIn("LATE_FEES", "Late fees", (), ("late fee", "late fees", "penalty")),
        BuiltIn("BROKERAGE", "Brokerage and demat", (), ("brokerage", "demat charges")),
        BuiltIn("ADVISERS", "Accountant and lawyer", (), ("chartered accountant", "lawyer", "notary")),
    )),
    BuiltIn("INVESTMENTS", "Investments", words=("investment",), parts=(
        BuiltIn("COLLECTIONS", "Collections", (), ("coin collection", "stamp collection", "antique", "antiques")),
        BuiltIn("FINANCIAL_INVESTMENTS", "Financial investments", (
            "Zerodha", "Groww", "Upstox", "Angel One", "Kuvera", "INDmoney",
        ), ("mutual fund", "mutual funds", "shares", "stocks", "sip")),
        BuiltIn("REALTY", "Realty", (), ("plot", "flat booking", "real estate")),
        BuiltIn("SAVINGS", "Savings", (), ("fixed deposit", "recurring deposit", "ppf")),
        BuiltIn("CHATTELS", "Vehicles and chattels", (), ("new car", "new bike", "car purchase", "bike purchase")),
    )),
    BuiltIn("CASH", "Cash", words=("cash",), parts=(
        BuiltIn("ATM", "Taken out at an ATM", (), ("atm",)),
        BuiltIn("SMALL_CASH", "Small daily spending", (), ("petty cash",)),
    )),
    BuiltIn("OTHER", "Other", parts=(
        BuiltIn("LENT", "Lent to someone", (), ("lent",)),
        BuiltIn("WORK", "Work expenses", (), ("work expense", "office expense")),
        BuiltIn("LOST", "Lost or stolen", (), ("lost", "stolen")),
    )),
    BuiltIn("OTHER_INCOME", "Income", kind=INCOME, was=("Other income",), parts=(
        BuiltIn("SALARY", "Wage and invoices", words=(
            "salary", "payroll", "wage", "wages", "bonus", "incentive", "stipend", "freelance", "invoice",
        ), was=("Salary",)),
        BuiltIn("INTEREST", "Interest and dividends", words=("interest", "dividend")),
        BuiltIn("REFUND", "Refunds", words=("refund", "tax refund", "cashback", "reward", "reimbursement"),
            was=("Refunds and cashback",)),
        BuiltIn("RENT_RECEIVED", "Rental income", words=("rent",), was=("Rent received",)),
        BuiltIn("LENDING", "Lending and renting", words=("paid back", "returned", "loan returned")),
        BuiltIn("GIFT_RECEIVED", "Gifts", words=("gift", "gifts"), was=("Gifts received",)),
        BuiltIn("SOLD", "Sale", words=("sold", "sale"), was=("Things sold",)),
        BuiltIn("CHECKS", "Checks and coupons", words=("cheque", "check", "coupon", "voucher")),
        BuiltIn("GRANTS", "Dues and grants", words=("grant", "scholarship", "subsidy", "dues")),
        BuiltIn("CHILD_SUPPORT", "Child support", words=("child support", "alimony")),
        BuiltIn("LOTTERY", "Lottery and gambling", words=("lottery", "jackpot", "gambling")),
    )),
)
# fmt: on

# Lines that are gone, and where their payments went
REPLACED = {
    "QUICK_DELIVERY": "GROCERIES",
    "SUPERMARKET": "GROCERIES",
    "KIRANA": "GROCERIES",
    "FRUIT_VEGETABLES": "GROCERIES",
    "DAIRY": "GROCERIES",
    "MEAT": "GROCERIES",
    "HOUSEHOLD": "GROCERIES",
    "ELECTRICITY": "ENERGY",
    "WATER": "ENERGY",
    "GAS": "ENERGY",
    "SOCIETY": "REPAIRS",
    "FURNITURE": "HOME_GARDEN",
    "APPLIANCES": "HOME_GARDEN",
    "SPORTS_GOODS": "FREE_TIME",
    "PAY": "SALARY",
    "BONUS": "SALARY",
    "STIPEND": "SALARY",
    "FREELANCE": "SALARY",
    "BANK_INTEREST": "INTEREST",
    "DIVIDEND": "INTEREST",
    "REFUNDS": "REFUND",
    "CASHBACK": "REFUND",
    "TAX_REFUND": "REFUND",
    "REIMBURSEMENT": "REFUND",
    "PAID_BACK": "LENDING",
}

# Every category with the kind and the key of its main category, main ones before their parts
ALL = [(item, main.kind, None if item is main else main.key) for main in BUILT_IN for item in (main, *main.parts)]
PLACES = {item.key: place for place, (item, _, _) in enumerate(ALL)}
MAIN_WORDS = {main.key: tuple(plain(word) for word in main.words) for main in BUILT_IN}


def _keys_by_name(pairs: Iterable[tuple[str, str]]) -> dict[str, list[str]]:
    result: dict[str, list[str]] = {}
    for name, key in pairs:
        result.setdefault(plain(name), []).append(key)
    return result


MERCHANTS = _keys_by_name((name, item.key) for item, _, _ in ALL for name in item.merchants)
WORDS = {
    kind: _keys_by_name((word, item.key) for item, its_kind, _ in ALL if its_kind == kind for word in item.words)
    for kind in (EXPENSE, INCOME)
}


def built_in_keys(kind: str, key: str, note: str) -> tuple[list[str], str]:
    """The categories that fit a payee and a note, both in plain words, and how they were found.
    There is more than one when the same merchant or word belongs to several."""
    if kind == EXPENSE and (found := longest_match(key, MERCHANTS)):
        return MERCHANTS[found], "MERCHANT"
    for text in (key, note):
        if found := longest_match(text, WORDS[kind]):
            return WORDS[kind][found], "WORDS"
    return [], "UNKNOWN"
