"""The catalogue of everything that is not a mutual fund, stock or ETF.

Each type says how it is valued, which questions its form asks and which official rates it follows. The
screens are drawn from this list, so a new type needs an entry here and nothing else.
"""

from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from app.calculations import accounts, official_rates

# How a type is valued
DEPOSIT = "DEPOSIT"  # one amount at a rate until a date
RECURRING = "RECURRING"  # the same amount every month until a date
ACCOUNT = "ACCOUNT"  # money in and out, with interest on the balance
UNITS = "UNITS"  # a quantity at a price
VALUE = "VALUE"  # money in and out, worth what the user says

ENTRY_KINDS = {
    DEPOSIT: (),
    RECURRING: (),
    ACCOUNT: ("DEPOSIT", "WITHDRAW", "VALUE", "RATE"),
    UNITS: ("BUY", "SELL", "VALUE", "INCOME"),
    VALUE: ("DEPOSIT", "WITHDRAW", "VALUE", "INCOME"),
}

Options = tuple[tuple[str, str], ...]


@dataclass(frozen=True)
class Field:
    """One question on the form. A name that is no column of the table is kept under details."""

    name: str
    label: str
    kind: str = "text"  # text, money, price, quantity, percent, date, past_date or choice
    required: bool = False
    hint: str | None = None
    options: Options = ()
    default: str | None = None

    @property
    def example(self) -> str | None:
        """Shown inside the empty field."""
        text = EXAMPLES.get(self.label) or EXAMPLES.get(self.name) or EXAMPLES.get(self.kind)
        return text and f"e.g. {text}"


# By label, by name or by kind of answer, whichever is found first
EXAMPLES = {
    "Bank": "HDFC Bank",
    "Bank or post office": "State Bank of India",
    "Post office or bank": "Post office, Andheri",
    "Issuer": "NABARD",
    "Bought from": "Tanishq",
    "Bought through": "ICICI Bank",
    "Employer": "Infosys",
    "Department": "Ministry of Railways",
    "Pension fund manager": "SBI Pension Funds",
    "City or address": "Baner, Pune",
    "Insurer": "LIC",
    "Borrower": "Rahul Verma",
    "Platform": "Faircent",
    "Company": "Acme Private Limited",
    "Manager": "Motilal Oswal",
    "Fund house": "Edelweiss",
    "name": "Holiday savings",
    "notes": "Papers are in the blue folder",
    "nominee": "Priya Sharma",
    "reference": "4821",
    "uan": "7306",
    "child": "Anaya Sharma",
    "isin": "INE261F08DK7",
    "credit_rating": "AAA",
    "series": "2023-24 Series IV",
    "area": "1100",
    "money": "50000",
    "price": "6500",
    "quantity": "10",
    "percent": "7.1",
}

# In the menu and above the page of a type. The others are short enough already
SHORT = {
    "BANK_FD": "Fixed deposits",
    "TAX_SAVER_FD": "Tax saver FDs",
    "BANK_RD": "Recurring deposits",
    "CORPORATE_FD": "Company deposits",
    "SAVINGS_ACCOUNT": "Savings accounts",
    "PO_TD": "Post office deposits",
    "PO_MIS": "Monthly Income",
    "NSC": "NSC",
    "KVP": "KVP",
    "SCSS": "Senior Citizens",
    "PPF": "PPF",
    "EPF": "EPF",
    "VPF": "VPF",
    "GPF": "GPF",
    "SSY": "Sukanya Samriddhi",
    "NPS": "NPS",
    "GOVT_BOND": "Government bonds",
    "STATE_BOND": "State bonds",
    "T_BILL": "Treasury bills",
    "CORPORATE_BOND": "Corporate bonds",
    "TAX_FREE_BOND": "Tax free bonds",
    "ZERO_COUPON_BOND": "Zero coupon bonds",
    "CAPITAL_GAIN_BOND": "54EC bonds",
    "RBI_FLOATING": "RBI floating bonds",
    "GOLD_COIN": "Gold coins and bars",
    "SGB": "Gold bonds (SGB)",
    "HOUSE": "Houses and flats",
    "LAND": "Land and plots",
    "COMMERCIAL_PROPERTY": "Shops and offices",
    "INSURANCE_PLAN": "Insurance policies",
    "ULIP": "ULIPs",
    "LOAN_GIVEN": "Money lent",
    "P2P_LENDING": "Peer lending",
    "CHIT_FUND": "Chit funds",
    "UNLISTED_SHARES": "Unlisted shares",
    "PMS": "PMS",
    "AIF": "AIFs",
    "STARTUP": "Startups",
}


@dataclass(frozen=True)
class InvestmentType:
    key: str
    name: str
    group: str
    method: str
    about: str
    fields: tuple[Field, ...]
    unit: str | None = None  # gram, bond, unit
    tenure_months: int | None = None  # fills in the maturity date when it is left empty
    tenure_from_march: bool = False  # PPF counts its years from the end of the financial year
    compounding: int = 0
    payout: int = 0
    calendar: bool = False
    rates: tuple[tuple[date, Decimal], ...] = ()
    follows_rates: bool = False  # new official rates apply to money already in
    rule: str = accounts.NONE
    credit_months: tuple[int, ...] = (3,)
    labels: tuple[str, ...] = ()  # kinds of contribution
    retired: bool = False  # what is there stays, but no new ones
    multiple: Decimal | None = None
    pays_back_face: bool = False
    by_days: bool = False  # interest for the actual days of every quarter, see bank_deposits.py
    world: str | None = None  # Yahoo's symbol for the world price in dollars
    yearly_limit: Decimal | None = None  # the most one account may get in a financial year

    @property
    def short(self) -> str:
        """The name in the menu, where there is room for a few words."""
        return SHORT.get(self.key, self.name)


# ---------- Questions used by several types ----------

COMPOUNDING: Options = (
    ("4", "Every quarter"),
    ("12", "Every month"),
    ("2", "Every half year"),
    ("1", "Every year"),
    ("0", "Simple interest"),
)
PAYOUT: Options = (
    ("0", "At maturity"),
    ("12", "Every month"),
    ("4", "Every quarter"),
    ("2", "Every half year"),
    ("1", "Every year"),
)
YES_NO: Options = (("No", "No"), ("Yes", "Yes"))
PURITY_GOLD: Options = (("24K", "24K (999)"), ("22K", "22K (916)"), ("18K", "18K (750)"), ("14K", "14K (585)"))
PURITY_SILVER: Options = (("999", "999 fine"), ("925", "925 sterling"), ("Other", "Other"))

NICKNAME = Field("name", "Your name for it", hint="Leave empty to use the type and where it is held")
NOTES = Field("notes", "Notes")
NOMINEE = Field("nominee", "Nominee")
NUMBER = Field("reference", "Account or certificate number", hint="The last 4 digits are enough")


def _where(label: str, required: bool = True) -> Field:
    return Field("institution", label, required=required)


def _choice(name: str, label: str, options: Options, **more) -> Field:
    return Field(name, label, "choice", options=options, default=options[0][0], **more)


OPENED = Field("start_date", "Opened on", "past_date", required=True)
MATURES = Field("maturity_date", "Matures on", "date", required=True)
MATURES_AUTO = Field("maturity_date", "Matures on", "date", hint="Worked out for you if you leave it empty")
RATE = Field("rate", "Interest rate (% a year)", "percent", required=True)
RATE_SUGGESTED = Field(
    "rate", "Interest rate (% a year)", "percent", required=True, hint="The official rate of that date is filled in"
)
AMOUNT = Field("amount", "Amount deposited (₹)", "money", required=True)
SENIOR = _choice("senior_citizen", "Senior citizen rate", YES_NO)
RENEWS = _choice("auto_renewal", "Renews on its own", YES_NO)
PENALTY = Field("penalty", "Penalty for closing early (%)", "percent")
TAX_CUT = _choice("tds", "Is TDS deducted?", YES_NO)

# Worked out for the user, who can put in what the receipt says instead
RECEIPT = (
    Field("current_amount", "Amount so far (₹)", "money"),
    Field("current_on", "Amount so far is of", "past_date"),
    Field("maturity_amount", "Maturity amount (₹)", "money"),
)

# An account that already has money in it
BALANCE = Field("balance", "Balance so far (₹)", "money", hint="From your passbook. Leave empty for a new account")
BALANCE_ON = Field("balance_on", "Balance as on", "past_date", hint="Counted as money invested on this date")
MONTHLY = Field(
    "monthly_amount", "Monthly contribution (₹)", "money", hint="Added by itself every month until you stop it"
)
MONTHLY_FROM = Field("monthly_from", "First monthly contribution on", "past_date")


def _purchase(unit: str, price_label: str, charges: str | None = "Charges (₹)", price_hint: str | None = None):
    fields = [
        Field("bought_on", "Bought on", "past_date", required=True),
        Field("quantity", unit, "quantity", required=True),
        Field("price", price_label, "price", required=True, hint=price_hint),
    ]
    if charges:
        fields.append(Field("charges", charges, "money"))
    return tuple(fields)


def _bank_deposit(key: str, name: str, about: str, *more: Field, group: str = "Bank deposits", **values):
    return InvestmentType(
        key,
        name,
        group,
        DEPOSIT,
        about,
        (
            _where("Bank"),
            AMOUNT,
            OPENED,
            values.pop("matures", MATURES),
            RATE,
            _choice("compounding", "Interest is compounded", COMPOUNDING),
            _choice("payout", "Interest is paid", PAYOUT),
            *RECEIPT,
            *more,
            NICKNAME,
            NUMBER,
            NOMINEE,
            NOTES,
        ),
        by_days=True,
        **values,
    )


def _post_office(key: str, name: str, about: str, rates, **values) -> InvestmentType:
    values = {"group": "Post office and certificates", "method": DEPOSIT, "tenure_months": 60, **values}
    amount = values.pop("amount", AMOUNT)
    return InvestmentType(
        key=key,
        name=name,
        about=about,
        rates=tuple(rates),
        fields=(
            amount,
            Field("start_date", "Bought on", "past_date", required=True),
            RATE_SUGGESTED,
            MATURES_AUTO if values["tenure_months"] else MATURES,
            *values.pop("more", ()),
            _where("Post office or bank", False),
            NICKNAME,
            NUMBER,
            NOMINEE,
            NOTES,
        ),
        **values,
    )


def _bond(key: str, name: str, about: str, *more: Field, coupon: bool = True, **values) -> InvestmentType:
    interest = (
        Field("rate", "Coupon (% a year)", "percent", required=True),
        _choice("payout", "Interest is paid", PAYOUT[3:4] + PAYOUT[4:] + PAYOUT[1:3]),
    )
    return InvestmentType(
        key,
        name,
        "Bonds",
        UNITS,
        about,
        (
            _where("Issuer"),
            *_purchase("Number of bonds", "Price paid per bond (₹)", "Brokerage and accrued interest (₹)"),
            Field(
                "face_value",
                "Face value per bond (₹)",
                "price",
                required=True,
                hint="Paid back at maturity",
                default=values.pop("face", "1000"),
            ),
            *(interest if coupon else ()),
            MATURES,
            *more,
            Field("isin", "ISIN"),
            NICKNAME,
            NOTES,
        ),
        unit="bond",
        pays_back_face=True,
        **values,
    )


def _metal(
    key: str,
    name: str,
    about: str,
    world: str,
    *more: Field,
    unit: str = "gram",
    charges: str,
    quantity: str | None = None,
    **values,
):
    return InvestmentType(
        key,
        name,
        values.pop("group", "Gold, silver and metals"),
        UNITS,
        about,
        (
            *_purchase(
                quantity or f"Weight ({unit}s)",
                f"Price per {unit} (₹)",
                charges,
                "Without charges or tax. Later prices are estimated from this one and the world price",
            ),
            *more,
            _where("Bought from", False),
            NICKNAME,
            NOTES,
        ),
        unit=unit,
        world=world,
        **values,
    )


def _account(key: str, name: str, about: str, *more: Field, group: str = "Retirement and long-term savings", **values):
    return InvestmentType(
        key,
        name,
        group,
        ACCOUNT,
        about,
        (
            _where(values.pop("where", "Bank or post office")),
            OPENED,
            BALANCE,
            BALANCE_ON,
            MONTHLY,
            MONTHLY_FROM,
            *more,
            NICKNAME,
            NUMBER,
            NOMINEE,
            NOTES,
        ),
        **values,
    )


def _valued(key: str, name: str, group: str, about: str, *more: Field, where: str, paid: str = "Amount paid (₹)"):
    return InvestmentType(
        key,
        name,
        group,
        VALUE,
        about,
        (
            _where(where, False),
            Field("invested_on", "Invested on", "past_date", required=True),
            Field("first_amount", paid, "money", required=True),
            Field("current_value", "Worth today (₹)", "money", hint="Leave empty if it is worth what you paid"),
            MONTHLY,
            *more,
            NICKNAME,
            NOTES,
        ),
    )


GOLD, SILVER, COPPER, PLATINUM, PALLADIUM = "GC=F", "SI=F", "HG=F", "PL=F", "PA=F"
WEIGHT_CHARGES = "Making charges and GST (₹)"
PROPERTY, OTHERS = "Property", "Insurance, lending and alternatives"

_ALL = (
    # ---------- Banks ----------
    _bank_deposit(
        "BANK_FD",
        "Fixed deposit (FD)",
        "Bank fixed deposit, cumulative or with regular payouts.",
        SENIOR,
        RENEWS,
        PENALTY,
        TAX_CUT,
    ),
    _bank_deposit(
        "TAX_SAVER_FD",
        "Tax saver FD",
        "Five year deposit under section 80C, locked until maturity.",
        SENIOR,
        TAX_CUT,
        matures=MATURES_AUTO,
        tenure_months=60,
    ),
    InvestmentType(
        "BANK_RD",
        "Recurring deposit (RD)",
        "Bank deposits",
        RECURRING,
        "The same amount every month, compounded every quarter by most banks.",
        (
            _where("Bank"),
            Field("amount", "Monthly instalment (₹)", "money", required=True),
            Field("start_date", "First instalment on", "past_date", required=True),
            MATURES,
            RATE,
            _choice("compounding", "Interest is compounded", COMPOUNDING),
            *RECEIPT,
            SENIOR,
            PENALTY,
            TAX_CUT,
            NICKNAME,
            NUMBER,
            NOMINEE,
            NOTES,
        ),
        by_days=True,
    ),
    _bank_deposit(
        "CORPORATE_FD",
        "Company fixed deposit",
        "Deposit with an NBFC or housing finance company.",
        Field("credit_rating", "Credit rating"),
        SENIOR,
        PENALTY,
        TAX_CUT,
    ),
    _account(
        "SAVINGS_ACCOUNT",
        "Savings account",
        "Interest on every day's balance, added each quarter.",
        RATE,
        group="Bank deposits",
        where="Bank",
        rule=accounts.DAILY,
        credit_months=(3, 6, 9, 12),
        retired=True,  # savings accounts are under Accounts now
    ),
    # ---------- Post office ----------
    _post_office(
        "PO_TD",
        "Post office time deposit",
        "One, two, three or five year deposit that pays interest yearly.",
        (),
        more=(),
        tenure_months=None,
        compounding=4,
        payout=1,
    ),
    _post_office(
        "PO_RD",
        "Post office RD",
        "Sixty monthly instalments, compounded every quarter.",
        official_rates.POST_OFFICE_RD,
        method=RECURRING,
        compounding=4,
        amount=Field("amount", "Monthly instalment (₹)", "money", required=True),
    ),
    _post_office(
        "PO_MIS",
        "Monthly Income Scheme (MIS)",
        "Five years, with interest paid every month.",
        official_rates.MONTHLY_INCOME,
        payout=12,
    ),
    _post_office(
        "NSC",
        "National Savings Certificate (NSC)",
        "Five years, compounded yearly and paid at maturity.",
        official_rates.NSC,
        compounding=1,
    ),
    _post_office(
        "KVP",
        "Kisan Vikas Patra (KVP)",
        "Doubles your money at maturity.",
        official_rates.KVP,
        compounding=1,
        tenure_months=115,
        multiple=Decimal(2),
    ),
    _post_office(
        "SCSS",
        "Senior Citizens' Savings Scheme (SCSS)",
        "Five years, with interest paid every quarter.",
        official_rates.SENIOR_CITIZEN,
        payout=4,
        calendar=True,
    ),
    # ---------- Retirement ----------
    _account(
        "PPF",
        "Public Provident Fund (PPF)",
        "Fifteen years, up to ₹1.5 lakh a year. Money in by the 5th earns that month's interest.",
        MATURES_AUTO,
        tenure_months=180,
        tenure_from_march=True,
        yearly_limit=Decimal(150_000),
        rates=tuple(official_rates.PPF),
        follows_rates=True,
        rule=accounts.FROM_FIFTH,
    ),
    _account(
        "EPF",
        "Employees' Provident Fund (EPF)",
        "Your share and your employer's, at the rate EPFO declares.",
        Field(
            "employer_monthly", "Employer's monthly share (₹)", "money", hint="Only the part that goes to EPF, not EPS"
        ),
        Field("uan", "UAN", hint="The last 4 digits are enough"),
        where="Employer",
        rates=tuple(official_rates.EPF),
        follows_rates=True,
        rule=accounts.OPENING,
        labels=("Your share", "Employer's share"),
    ),
    _account(
        "VPF",
        "Voluntary Provident Fund (VPF)",
        "Extra contributions on top of EPF, at the same rate.",
        where="Employer",
        rates=tuple(official_rates.EPF),
        follows_rates=True,
        rule=accounts.OPENING,
    ),
    _account(
        "GPF",
        "General Provident Fund (GPF)",
        "For government employees, at the PPF rate.",
        where="Department",
        rates=tuple(official_rates.PPF),
        follows_rates=True,
        rule=accounts.FROM_FIFTH,
    ),
    _account(
        "SSY",
        "Sukanya Samriddhi (SSY)",
        "For a girl child, up to ₹1.5 lakh a year, for 21 years.",
        Field("child", "Name of the child"),
        MATURES_AUTO,
        tenure_months=252,
        yearly_limit=Decimal(150_000),
        rates=tuple(official_rates.SUKANYA),
        follows_rates=True,
        rule=accounts.FROM_FIFTH,
    ),
    InvestmentType(
        "NPS",
        "National Pension System (NPS)",
        "Retirement and long-term savings",
        UNITS,
        "Units of a pension fund. Add its NAV from your statement now and then.",
        (
            _where("Pension fund manager"),
            *_purchase("Units", "NAV (₹)"),
            _choice("tier", "Tier", (("Tier 1", "Tier 1"), ("Tier 2", "Tier 2"))),
            _choice(
                "scheme",
                "Scheme",
                (
                    ("E", "E (shares)"),
                    ("C", "C (company bonds)"),
                    ("G", "G (government bonds)"),
                    ("A", "A (alternatives)"),
                    ("Mixed", "Mixed"),
                ),
            ),
            Field("reference", "PRAN", hint="The last 4 digits are enough"),
            NICKNAME,
            NOTES,
        ),
        unit="unit",
    ),
    # ---------- Bonds ----------
    _bond(
        "GOVT_BOND",
        "Government bond (G-Sec)",
        "Bond of the Government of India, with interest every half year.",
        face="100",
    ),
    _bond(
        "STATE_BOND",
        "State government bond (SDL)",
        "State Development Loan, with interest every half year.",
        face="100",
    ),
    _bond(
        "T_BILL",
        "Treasury bill",
        "Bought below its face value and paid back in full within a year.",
        coupon=False,
        face="100",
    ),
    _bond(
        "CORPORATE_BOND",
        "Corporate bond or NCD",
        "Company bond with regular interest.",
        Field("credit_rating", "Credit rating"),
        _choice("security", "Secured or unsecured", (("Secured", "Secured"), ("Unsecured", "Unsecured"))),
    ),
    _bond("TAX_FREE_BOND", "Tax free bond", "Bond of a public company whose interest is not taxed."),
    _bond(
        "ZERO_COUPON_BOND",
        "Zero coupon bond",
        "Pays no interest, but is bought well below its face value.",
        coupon=False,
    ),
    InvestmentType(
        "CAPITAL_GAIN_BOND",
        "Capital gain bond (54EC)",
        "Bonds",
        DEPOSIT,
        "REC, PFC, IRFC or HUDCO bond that saves tax on a property sale. Locked for five years.",
        (
            _where("Issuer"),
            AMOUNT,
            Field("start_date", "Allotted on", "past_date", required=True),
            RATE,
            MATURES_AUTO,
            NICKNAME,
            NUMBER,
            NOTES,
        ),
        tenure_months=60,
        payout=1,
    ),
    InvestmentType(
        "RBI_FLOATING",
        "RBI floating rate savings bond",
        "Bonds",
        DEPOSIT,
        "Seven years. The rate is set again every January and July, 0.35 above NSC.",
        (
            AMOUNT,
            Field("start_date", "Bought on", "past_date", required=True),
            MATURES_AUTO,
            _where("Bought through", False),
            NICKNAME,
            NUMBER,
            NOMINEE,
            NOTES,
        ),
        tenure_months=84,
        payout=2,
        calendar=True,
        rates=tuple(official_rates.RBI_FLOATING),
        follows_rates=True,
    ),
    # ---------- Metals ----------
    _metal(
        "GOLD_JEWELLERY",
        "Gold jewellery",
        "Valued by the weight of gold in it.",
        GOLD,
        _choice("purity", "Purity", PURITY_GOLD[1:] + PURITY_GOLD[:1]),
        charges=WEIGHT_CHARGES,
    ),
    _metal(
        "GOLD_COIN",
        "Gold coin or bar",
        "Physical gold.",
        GOLD,
        _choice("purity", "Purity", PURITY_GOLD),
        charges=WEIGHT_CHARGES,
    ),
    _metal(
        "DIGITAL_GOLD", "Digital gold", "Gold held for you by MMTC-PAMP, SafeGold or Augmont.", GOLD, charges="GST (₹)"
    ),
    InvestmentType(
        "SGB",
        "Sovereign Gold Bond (SGB)",
        "Gold, silver and metals",
        UNITS,
        "Follows the gold price and pays 2.5% a year on the issue price, for eight years.",
        (
            *_purchase("Units (grams)", "Price paid per gram (₹)"),
            Field(
                "face_value", "Issue price per gram (₹)", "price", required=True, hint="Interest is worked out on this"
            ),
            Field("rate", "Interest rate (% a year)", "percent", required=True, default="2.5"),
            MATURES,
            Field("series", "Series"),
            NICKNAME,
            NOTES,
        ),
        unit="gram",
        world=GOLD,
        payout=2,
    ),
    _metal(
        "SILVER",
        "Silver",
        "Coins, bars, jewellery or utensils.",
        SILVER,
        _choice("purity", "Purity", PURITY_SILVER),
        charges=WEIGHT_CHARGES,
    ),
    _metal(
        "COPPER",
        "Copper",
        "Physical copper.",
        COPPER,
        _choice("form", "Form", (("Bar", "Bar"), ("Wire", "Wire"), ("Other", "Other"))),
        unit="kilogram",
        charges="Charges and GST (₹)",
    ),
    _metal("PLATINUM", "Platinum", "Coins, bars or jewellery.", PLATINUM, charges=WEIGHT_CHARGES),
    _metal("PALLADIUM", "Palladium", "Coins or bars.", PALLADIUM, charges=WEIGHT_CHARGES),
    # ---------- Property ----------
    _valued(
        "HOUSE",
        "House or flat",
        PROPERTY,
        "A home. Update its value when you know better, and add any rent.",
        Field("area", "Area (sq ft)"),
        where="City or address",
    ),
    _valued(
        "LAND",
        "Land or plot",
        PROPERTY,
        "Residential plot or farm land.",
        Field("area", "Area"),
        where="City or address",
    ),
    _valued(
        "COMMERCIAL_PROPERTY",
        "Shop or office",
        PROPERTY,
        "Property you rent out or work from.",
        Field("area", "Area (sq ft)"),
        where="City or address",
    ),
    # ---------- The rest ----------
    _valued(
        "INSURANCE_PLAN",
        "Endowment or money back policy",
        OTHERS,
        "Life insurance that also saves. Not for term plans.",
        Field("sum_assured", "Sum assured (₹)", "money"),
        Field("maturity_date", "Matures on", "date"),
        NUMBER,
        where="Insurer",
        paid="First premium (₹)",
    ),
    _valued(
        "ULIP",
        "Unit linked plan (ULIP)",
        OTHERS,
        "Insurance invested in the market.",
        Field("maturity_date", "Matures on", "date"),
        NUMBER,
        where="Insurer",
        paid="First premium (₹)",
    ),
    InvestmentType(
        "LOAN_GIVEN",
        "Money lent to someone",
        OTHERS,
        DEPOSIT,
        "A private loan with interest.",
        (
            _where("Borrower"),
            Field("amount", "Amount lent (₹)", "money", required=True),
            Field("start_date", "Lent on", "past_date", required=True),
            Field("maturity_date", "Due back on", "date", required=True),
            RATE,
            _choice("compounding", "Interest is compounded", COMPOUNDING[-1:] + COMPOUNDING[:-1]),
            _choice("payout", "Interest is paid", PAYOUT),
            NICKNAME,
            NOTES,
        ),
    ),
    _valued(
        "P2P_LENDING", "Peer to peer lending", OTHERS, "Lending through an RBI registered platform.", where="Platform"
    ),
    _valued(
        "CHIT_FUND",
        "Chit fund",
        OTHERS,
        "Monthly payments to a registered chit.",
        Field("chit_value", "Chit value (₹)", "money"),
        Field("maturity_date", "Ends on", "date"),
        where="Company",
        paid="First instalment (₹)",
    ),
    InvestmentType(
        "UNLISTED_SHARES",
        "Unlisted shares or ESOPs",
        OTHERS,
        UNITS,
        "Shares that are not on NSE or BSE.",
        (_where("Company"), *_purchase("Shares", "Price per share (₹)"), NICKNAME, NOTES),
        unit="share",
    ),
    _valued("PMS", "Portfolio management (PMS)", OTHERS, "A portfolio run for you by a manager.", where="Manager"),
    _valued(
        "AIF",
        "Alternative investment fund (AIF)",
        OTHERS,
        "Venture, private credit and other private funds.",
        _choice("aif_category", "Category", (("1", "Category 1"), ("2", "Category 2"), ("3", "Category 3"))),
        where="Fund house",
    ),
    _valued("STARTUP", "Startup investment", OTHERS, "Angel investment in a private company.", where="Company"),
    _metal(
        "BITCOIN",
        "Bitcoin",
        "Priced with the world price.",
        "BTC-USD",
        unit="coin",
        quantity="Coins",
        charges="Fees (₹)",
        group="Crypto",
    ),
    _metal(
        "ETHER",
        "Ether",
        "Priced with the world price.",
        "ETH-USD",
        unit="coin",
        quantity="Coins",
        charges="Fees (₹)",
        group="Crypto",
    ),
    _valued(
        "COLLECTIBLES", "Art and collectibles", OTHERS, "Paintings, watches, coins and the like.", where="Bought from"
    ),
)

TYPES: dict[str, InvestmentType] = {item.key: item for item in _ALL}

# KVP matures when the money has doubled, so a lower rate takes longer
KVP_MONTHS = {Decimal("7.5"): 115, Decimal("7.2"): 120, Decimal("7"): 123, Decimal("6.9"): 124}
