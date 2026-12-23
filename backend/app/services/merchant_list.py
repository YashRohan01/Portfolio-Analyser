"""The built-in categories and subcategories, and the merchants and words that belong to each. Add new ones here.

This list can be changed at any time. A key is what ties a line here to the category every user already has, so keep it
when a name changes, and don't take one away: past transactions point at it. New lines appear for everybody by
themselves, and past payments that were only in the main category move into a new subcategory that fits them.

Names are matched as whole words. A name of one or two letters, such as "Vi", has to be the whole payee.
"""

from dataclasses import dataclass

from app.calculations.payees import longest_match, plain

EXPENSE = "EXPENSE"
INCOME = "INCOME"


@dataclass(frozen=True)
class BuiltIn:
    key: str
    name: str
    merchants: tuple[str, ...] = ()
    words: tuple[str, ...] = ()  # what the payment was for, tried after every merchant
    parts: tuple["BuiltIn", ...] = ()  # its subcategories
    kind: str = EXPENSE  # subcategories follow their main category


# fmt: off
BUILT_IN = (
    BuiltIn("FOOD", "Restaurants and food delivery", parts=(
        BuiltIn("FOOD_DELIVERY", "Food delivery", ("Swiggy", "Zomato", "EatSure"), ("food delivery",)),
        BuiltIn("EATING_OUT", "Eating out", (
            "Domino's", "McDonald's", "KFC", "Pizza Hut", "Burger King", "Subway", "Haldiram's", "Barbeque Nation",
        ), ("restaurant", "lunch", "dinner", "breakfast", "biryani", "canteen")),
        BuiltIn("CAFES", "Cafes, tea and snacks", (
            "Starbucks", "Third Wave", "Blue Tokai", "Cafe Coffee Day", "Chaayos", "Chai Point",
        ), ("cafe", "snacks", "tea", "chai", "coffee", "juice", "samosa")),
        BuiltIn("SWEETS", "Sweets and bakery", (), ("bakery", "sweets", "mithai", "cake", "ice cream")),
        BuiltIn("BARS", "Bars and alcohol", (), ("bar", "pub", "alcohol", "beer", "wine", "liquor")),
    )),
    BuiltIn("GROCERIES", "Groceries", words=("grocery", "groceries"), parts=(
        BuiltIn("QUICK_DELIVERY", "Quick delivery apps", (
            "Instamart", "Blinkit", "Zepto", "BBNow", "Flipkart Minutes",
        )),
        BuiltIn("SUPERMARKET", "Supermarket", (
            "BigBasket", "Big Basket", "DMart", "D Mart", "JioMart", "Jio Mart", "Amazon Fresh", "Reliance Fresh",
            "Reliance Smart", "More Supermarket", "Star Bazaar", "Spencer's",
        ), ("supermarket",)),
        BuiltIn("KIRANA", "Kirana store", (), ("kirana", "provision store")),
        BuiltIn("FRUIT_VEGETABLES", "Fruit and vegetables", (), (
            "vegetables", "vegetable", "fruits", "fruit", "sabzi",
        )),
        BuiltIn("DAIRY", "Milk and dairy", ("Country Delight", "Milkbasket", "Nandini", "Mother Dairy", "Amul"), (
            "milk", "curd", "paneer", "dairy",
        )),
        BuiltIn("MEAT", "Meat, fish and eggs", ("Licious", "FreshToHome"), (
            "chicken", "mutton", "fish", "eggs", "meat",
        )),
        BuiltIn("HOUSEHOLD", "Cleaning and household supplies", (), ("detergent", "cleaning supplies", "toiletries")),
    )),
    BuiltIn("TRANSPORT", "Transport and fuel", parts=(
        BuiltIn("FUEL", "Fuel and charging", (
            "Indian Oil", "IOCL", "HP", "HPCL", "HP Petrol", "Hindustan Petroleum", "Bharat Petroleum", "BPCL",
            "Shell", "Nayara",
        ), ("petrol", "diesel", "fuel", "cng", "ev charging")),
        BuiltIn("CABS", "Cabs, autos and bike taxis", ("Uber", "Ola", "Rapido", "Namma Yatri", "BluSmart"), (
            "auto", "autorickshaw", "rickshaw", "taxi", "cab",
        )),
        BuiltIn("PUBLIC_TRANSPORT", "Metro, bus and local train", ("DMRC", "BMRCL", "BMTC"), (
            "metro", "bus", "local train",
        )),
        BuiltIn("PARKING_TOLLS", "Parking and tolls", ("FASTag",), ("parking", "toll")),
        BuiltIn("VEHICLE_CARE", "Vehicle service and repairs", ("GoMechanic",), (
            "car service", "bike service", "car wash", "puncture", "tyre", "tyres", "mechanic",
        )),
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
    BuiltIn("SHOPPING", "Shopping", ("Amazon", "Flipkart", "Meesho"), ("shopping",), (
        BuiltIn("CLOTHES", "Clothes and shoes", (
            "Myntra", "Ajio", "Zara", "H&M", "Westside", "Zudio", "Max Fashion", "Bata",
        ), ("clothes", "shirt", "shirts", "jeans", "saree", "shoes", "tailor")),
        BuiltIn("ELECTRONICS", "Phones and electronics", ("Croma", "Reliance Digital", "Vijay Sales"), (
            "mobile phone", "laptop", "headphones", "charger", "electronics",
        )),
        BuiltIn("JEWELLERY", "Jewellery and watches", ("Tanishq", "Titan", "CaratLane"), ("jewellery", "wristwatch")),
        BuiltIn("SPORTS_GOODS", "Sports and outdoor gear", ("Decathlon",), ("sports shop",)),
        BuiltIn("ACCESSORIES", "Bags and accessories", (), ("handbag", "backpack", "sunglasses", "accessories")),
    )),
    BuiltIn("BILLS", "Bills and recharges", parts=(
        BuiltIn("MOBILE", "Mobile", ("Airtel", "Jio", "Vi", "Vodafone", "BSNL"), (
            "recharge", "phone bill", "mobile bill",
        )),
        BuiltIn("INTERNET", "Internet", ("ACT Fibernet", "Hathway", "JioFiber", "Airtel Xstream"), (
            "broadband", "wifi", "internet",
        )),
        BuiltIn("ELECTRICITY", "Electricity", ("BESCOM", "Tata Power", "Adani Electricity", "MSEDCL"), (
            "electricity",
        )),
        BuiltIn("WATER", "Water", (), ("water bill", "water tanker", "water can")),
        BuiltIn("GAS", "Cooking gas", (
            "Indane", "Bharat Gas", "HP Gas", "Mahanagar Gas", "Indraprastha Gas",
        ), ("gas bill", "gas cylinder")),
        BuiltIn("TV", "TV and DTH", ("Tata Play", "Dish TV"), ("dth", "cable tv")),
        BuiltIn("SOFTWARE", "Apps and cloud storage", ("iCloud", "Google One", "Microsoft 365"), ("app subscription",)),
    )),
    BuiltIn("ENTERTAINMENT", "Entertainment", parts=(
        BuiltIn("STREAMING", "Streaming and music", (
            "Netflix", "JioHotstar", "Hotstar", "Spotify", "Prime Video", "YouTube Premium", "SonyLIV", "ZEE5",
        )),
        BuiltIn("MOVIES", "Movies", ("BookMyShow", "PVR", "INOX", "Cinepolis"), ("movie", "movies")),
        BuiltIn("EVENTS", "Concerts and events", (), ("concert", "event ticket", "match ticket")),
        BuiltIn("GAMES", "Games", ("Steam", "PlayStation"), ("game", "games")),
        BuiltIn("HOBBIES", "Hobbies and clubs", (), ("hobby", "club")),
    )),
    BuiltIn("HEALTH", "Health", ("Apollo", "Practo"), parts=(
        BuiltIn("DOCTOR", "Doctor", (), ("doctor", "clinic", "consultation")),
        BuiltIn("MEDICINES", "Medicines", (
            "PharmEasy", "Tata 1mg", "1mg", "Netmeds", "MedPlus", "Apollo Pharmacy",
        ), ("medicine", "medicines", "pharmacy", "chemist")),
        BuiltIn("TESTS", "Tests and scans", ("Thyrocare", "Dr Lal PathLabs"), ("blood test", "mri", "x ray")),
        BuiltIn("HOSPITAL", "Hospital", (), ("hospital", "surgery")),
        BuiltIn("DENTAL_EYES", "Dentist and eye care", ("Lenskart",), ("dentist", "spectacles", "eye test")),
        BuiltIn("FITNESS", "Gym and fitness", ("Cult.fit", "Cultfit"), ("gym", "yoga", "swimming")),
    )),
    BuiltIn("PERSONAL_CARE", "Personal care", parts=(
        BuiltIn("SALON", "Salon and haircut", ("Lakme Salon",), ("salon", "haircut", "barber", "parlour", "spa")),
        BuiltIn("COSMETICS", "Cosmetics and skin care", ("Nykaa", "Purplle"), ("cosmetics", "makeup", "skin care")),
        BuiltIn("LAUNDRY", "Laundry and ironing", (), ("laundry", "dry cleaning", "ironing", "dhobi")),
    )),
    BuiltIn("HOME", "Home", parts=(
        BuiltIn("RENT", "Rent", ("NoBroker",), ("rent",)),
        BuiltIn("SOCIETY", "Society maintenance", ("MyGate", "NoBrokerHood"), ("maintenance", "society")),
        BuiltIn("HOUSE_HELP", "House help", (), ("maid", "cook", "driver", "gardener", "watchman")),
        BuiltIn("REPAIRS", "Repairs and services", ("Urban Company",), (
            "plumber", "electrician", "carpenter", "painter", "repair", "pest control",
        )),
        BuiltIn("FURNITURE", "Furniture and decor", ("IKEA", "Pepperfry", "Home Centre"), ("furniture", "curtains")),
        BuiltIn("APPLIANCES", "Appliances", (), ("fridge", "washing machine", "microwave", "appliance")),
    )),
    BuiltIn("FAMILY", "Children and family", parts=(
        BuiltIn("BABY", "Baby and child care", ("FirstCry",), ("diapers", "daycare", "creche", "babysitter")),
        BuiltIn("TOYS", "Toys and activities", ("Hamleys",), ("toy", "toys")),
        BuiltIn("POCKET_MONEY", "Pocket money", (), ("pocket money",)),
        BuiltIn("FAMILY_SUPPORT", "Money sent to family", (), ("sent home", "for parents")),
    )),
    BuiltIn("PETS", "Pets", parts=(
        BuiltIn("PET_FOOD", "Pet food and supplies", ("Supertails", "Heads Up For Tails"), ("dog food", "cat food")),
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
        BuiltIn("VEHICLE_INSURANCE", "Vehicle insurance", (), ("car insurance", "bike insurance")),
        BuiltIn("OTHER_INSURANCE", "Home and travel insurance", (), ("home insurance", "travel insurance")),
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
        BuiltIn("HOME_LOAN", "Home loan", (), ("home loan",)),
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
    BuiltIn("CASH", "Cash", words=("cash",), parts=(
        BuiltIn("ATM", "Taken out at an ATM", (), ("atm",)),
        BuiltIn("SMALL_CASH", "Small daily spending", (), ("petty cash",)),
    )),
    BuiltIn("OTHER", "Other", parts=(
        BuiltIn("LENT", "Lent to someone", (), ("lent",)),
        BuiltIn("WORK", "Work expenses", (), ("work expense", "office expense")),
        BuiltIn("LOST", "Lost or stolen", (), ("lost", "stolen")),
    )),
    BuiltIn("SALARY", "Salary", words=("salary", "payroll"), kind=INCOME, parts=(
        BuiltIn("PAY", "Monthly pay"),
        BuiltIn("BONUS", "Bonus and incentives", (), ("bonus", "incentive")),
        BuiltIn("STIPEND", "Stipend", (), ("stipend",)),
        BuiltIn("REIMBURSEMENT", "Reimbursements", (), ("reimbursement",)),
    )),
    BuiltIn("INTEREST", "Interest and dividends", kind=INCOME, parts=(
        BuiltIn("BANK_INTEREST", "Interest", (), ("interest",)),
        BuiltIn("DIVIDEND", "Dividends", (), ("dividend",)),
    )),
    BuiltIn("REFUND", "Refunds and cashback", kind=INCOME, parts=(
        BuiltIn("REFUNDS", "Refunds", (), ("refund",)),
        BuiltIn("CASHBACK", "Cashback and rewards", (), ("cashback", "reward")),
        BuiltIn("TAX_REFUND", "Tax refund", (), ("tax refund",)),
    )),
    BuiltIn("OTHER_INCOME", "Other income", kind=INCOME, parts=(
        BuiltIn("RENT_RECEIVED", "Rent received", (), ("rent",)),
        BuiltIn("FREELANCE", "Freelance and business", (), ("freelance", "invoice")),
        BuiltIn("GIFT_RECEIVED", "Gifts received", (), ("gift",)),
        BuiltIn("PAID_BACK", "Money paid back", (), ("paid back", "returned")),
        BuiltIn("SOLD", "Things sold", (), ("sold",)),
    )),
)
# fmt: on

# Every category with the kind and the key of its main category, main ones before their parts
ALL = [(item, main.kind, None if item is main else main.key) for main in BUILT_IN for item in (main, *main.parts)]
PLACES = {item.key: place for place, (item, _, _) in enumerate(ALL)}
MERCHANTS = {plain(name): item.key for item, _, _ in ALL for name in item.merchants}
WORDS = {
    kind: {plain(word): item.key for item, its_kind, _ in ALL if its_kind == kind for word in item.words}
    for kind in (EXPENSE, INCOME)
}


def built_in_key(kind: str, key: str, note: str) -> tuple[str, str] | None:
    """The category that fits a payee and a note, both in plain words, and how it was found."""
    if kind == EXPENSE and (found := longest_match(key, MERCHANTS)):
        return MERCHANTS[found], "MERCHANT"
    for text in (key, note):
        if found := longest_match(text, WORDS[kind]):
            return WORDS[kind][found], "WORDS"
    return None
