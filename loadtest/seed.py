"""Fills an empty database with made-up people for the load test. Run it from the backend folder:

    DATABASE_URL=postgresql://postgres:postgres@localhost:5432/kosh_load NAV_HISTORY_DIR=/tmp/kosh_navs \
        python ../loadtest/seed.py --users 600

Every price, name and amount is made up, and nothing is fetched from the internet. Each person has what somebody who
has used Kosh for a while has: three accounts, a year of spending, three SIPs that run for years, shares, deposits,
recurring payments and goals. The same number always gives the same person, so two runs can be compared.
"""

import argparse
import math
import os
import random
import sys
from concurrent.futures import ProcessPoolExecutor
from datetime import date, time, timedelta
from pathlib import Path

from sqlalchemy.engine import make_url

BACKEND = Path(__file__).resolve().parents[1] / "backend"
sys.path.insert(0, str(BACKEND))

# Nothing here may ever reach a database with real people in it
if make_url(os.environ.get("DATABASE_URL", "")).database not in ("kosh_load", "kosh_load_ci"):
    sys.exit("DATABASE_URL must name a database called kosh_load. This script fills it with made-up people.")
os.environ.setdefault("ENVIRONMENT", "dev")
os.environ.setdefault("JWT_SECRET", "only-for-the-load-test-and-long-enough")
os.environ.setdefault("ADMIN_TOKEN", "only-for-the-load-test")
os.environ.update(
    ENABLE_SCHEDULER="false",
    REQUESTS_PER_MINUTE="1000000",
    GUEST_REQUESTS_PER_MINUTE="1000000",
    WRITES_PER_MINUTE="1000000",
    REDIS_URL="",
    WEB_CONCURRENCY="1",
    # Closed doors, so that a missing price is an error here and never a request to somebody's server
    MFAPI_BASE_URL="http://127.0.0.1:9",
    YAHOO_BASE_URL="http://127.0.0.1:9",
    AMFI_NAV_URL="http://127.0.0.1:9",
    AMFI_HISTORY_URL="http://127.0.0.1:9",
    FUND_DATA_URL="http://127.0.0.1:9",
    FUND_FACTS_URL="http://127.0.0.1:9",
    EXPENSE_RATIO_URL="http://127.0.0.1:9",
)

PASSWORD = "load test password"
BENCHMARK_FUNDS = (120716, 100822, 147625, 147626, 147622, 148726, 147623, 148519, 119065, 101281)
HELD_FUNDS = tuple(range(200001, 200041))
ALL_FUNDS = 14_000  # about as many as AMFI lists
SYMBOLS = tuple(f"MADEUP{number}.NS" for number in range(1, 31))
CATEGORIES = ("Flexi Cap Fund", "Large Cap Fund", "Mid Cap Fund", "Small Cap Fund", "ELSS")
PAYEES = (
    ("Swiggy", 180, 900), ("Zomato", 150, 800), ("Blinkit", 100, 1500), ("Uber", 80, 600), ("Amazon", 200, 5000),
    ("Indian Oil", 500, 3000), ("Apollo Pharmacy", 100, 1200), ("BigBasket", 400, 3500), ("Netflix", 199, 649),
    ("Corner shop", 20, 400), ("Airtel", 299, 999), ("BookMyShow", 250, 1200),
)  # fmt: skip


def email_of(number: int) -> str:
    return f"load{number}@example.com"


def weekdays(first: date, last: date) -> list[date]:
    days = (first + timedelta(days=step) for step in range((last - first).days + 1))
    return [day for day in days if day.weekday() < 5]


def walk(seed: int, days: list[date], start: float) -> list[tuple[date, float]]:
    """A price that rises by about 12% a year, with good and bad days."""
    rng, price, points = random.Random(seed), start, []
    for day in days:
        price *= math.exp(rng.gauss(0.00045, 0.009))
        points.append((day, round(price, 4)))
    return points


def add_market(today: date) -> None:
    from sqlalchemy import insert

    from app.core.config import settings
    from app.db.session import SessionLocal
    from app.models import FundHoldings, FundPortfolioLinks, FundPortfolios, Mutual_Funds, StockPrices, Stocks

    settings.NAV_HISTORY_DIR.mkdir(parents=True, exist_ok=True)
    days = weekdays(date(2013, 1, 1), today)
    funds = []
    for number, code in enumerate((*BENCHMARK_FUNDS, *HELD_FUNDS)):
        points = walk(code, days, 20 + number)
        with (settings.NAV_HISTORY_DIR / f"{code}.csv").open("w", encoding="utf-8") as file:
            file.write("scheme_code,date,nav\n")
            file.writelines(f"{code},{day},{nav}\n" for day, nav in points)
        funds.append((code, points[-1][1]))
    funds += [(300000 + number, 10 + number % 90) for number in range(ALL_FUNDS - len(funds))]
    with SessionLocal() as db:
        db.execute(
            insert(Mutual_Funds),
            [
                {
                    "scheme_code": code,
                    "scheme_name": f"Example House {code % 40} {CATEGORIES[code % 5]} {code} - Direct Plan - Growth",
                    "fund_house": f"Example House {code % 40} Mutual Fund",
                    "category": f"Equity Scheme - {CATEGORIES[code % 5]}",
                    "latest_nav": nav,
                    "latest_nav_date": days[-1],
                }
                for code, nav in funds
            ],
        )
        for number, symbol in enumerate(SYMBOLS, 1):
            stock = Stocks(symbol=symbol, name=f"Made Up Company {number}", exchange="NSE", kind="STOCK", has_opens=True)
            stock.sector = f"Sector {number % 6}"
            db.add(stock)
            db.flush()
            db.execute(
                insert(StockPrices),
                [
                    {"stock_id": stock.id, "price_date": day, "close": close, "open": close}
                    for day, close in walk(number, days, 100 + 10 * number)
                ],
            )
        for code in HELD_FUNDS:
            rng = random.Random(code)
            portfolio = FundPortfolios(source_id=f"made-up/{code}", name=f"Fund {code}", month=f"{today:%Y-%m}", mark="1")
            portfolio.assets, portfolio.market_cap = {"Equity": 97, "Cash": 3}, {"Large": 60, "Mid": 25, "Small": 15}
            db.add(portfolio)
            db.flush()
            db.add(FundPortfolioLinks(scheme_code=code, portfolio_id=portfolio.id))
            companies = [
                {
                    "portfolio_id": portfolio.id, "position": position, "name": f"Listed Company {company}",
                    "isin": f"INE{company:06d}010", "industry": f"Industry {company % 20}", "asset": "Equity",
                    "weight": 97 / 60, "cap": ("Large", "Mid", "Small")[company % 3],
                }
                for position, company in enumerate(rng.sample(range(1, 400), 60), 1)
            ]  # fmt: skip
            db.execute(insert(FundHoldings), companies)
        db.commit()


def add_people(numbers: list[int], password_hash: str, today: date) -> int:
    from fastapi.testclient import TestClient
    from sqlalchemy import insert, select

    from app.core.security import create_access_token
    from app.db.session import SessionLocal
    from app.main import app
    from app.models import AccountEntries, Accounts, Categories, Users

    client = TestClient(app)
    for number in numbers:
        rng = random.Random(number)
        with SessionLocal() as db:
            user = Users(
                email=email_of(number), username=f"load{number}", password_hash=password_hash, first_name=f"Person {number}"
            )
            db.add(user)
            db.commit()
            user_id, public_id = user.id, user.public_id
        headers = {"Authorization": f"Bearer {create_access_token(public_id, password_hash)}"}

        def send(path: str, body: dict, headers=headers) -> dict:
            answer = client.post(path, json=body, headers=headers)
            if answer.status_code not in (200, 201, 204):
                raise RuntimeError(f"{path} answered {answer.status_code}: {answer.text}")
            return answer.json() if answer.content else {}

        since = today - timedelta(days=400)
        opened = {"opened_on": since.isoformat()}
        bank = send("/accounts", {"type": "SAVINGS", "name": "HDFC", "opening_balance": "900000", "bank": "HDFC Bank", **opened})
        card = send("/accounts", {"type": "CREDIT_CARD", "name": "Card", "opening_balance": "2000", "credit_limit": "200000", **opened})
        send("/accounts", {"type": "CASH", "name": "Cash", "opening_balance": "5000", **opened})
        client.get("/categories", headers=headers)

        funds = rng.sample(HELD_FUNDS, 3)
        for code in funds:
            start = today - timedelta(days=rng.randint(400, 1800))
            plan = {"interval_count": 1, "interval_unit": "MONTH", "start_date": start.isoformat()}
            send("/sips", {"scheme_code": code, "amount": str(rng.randrange(1000, 10000, 500)), "account_id": bank["id"], **plan})
        symbols = rng.sample(SYMBOLS, 3)
        for symbol in symbols:
            for _ in range(4):
                day = today - timedelta(days=rng.randint(30, 1500))
                trade = {"trade_date": day.isoformat(), "quantity": rng.randint(1, 30), "price": str(rng.randint(100, 400))}
                send("/stocks/transactions", {"symbol": symbol, "txn_type": "BUY", **trade})
        deposit = {
            "institution": "HDFC Bank", "amount": "100000", "start_date": (today - timedelta(days=300)).isoformat(),
            "maturity_date": (today + timedelta(days=430)).isoformat(), "rate": "7", "compounding": "4", "payout": "0",
        }  # fmt: skip
        send("/investments", {"type": "BANK_FD", "values": deposit})
        send("/investments", {"type": "PPF", "values": {"institution": "SBI", "start_date": "2020-04-10"}})
        for name, amount in (("Rent", "15000"), ("Internet", "999")):
            plan = {"interval_count": 1, "interval_unit": "MONTH", "start_date": (today - timedelta(days=180)).isoformat()}
            send("/recurring", {"name": name, "amount": amount, "account_id": bank["id"], **plan})
        for name, link in (("House", {"asset_type": "MUTUAL_FUND", "ref": str(funds[0]), "share": "100"}),
                           ("Travel", {"asset_type": "STOCK", "ref": symbols[0], "share": "50"})):  # fmt: skip
            goal = {"kind": name.upper(), "name": name, "target_amount": "1500000", "links": [link]}
            send("/goals", {**goal, "target_date": (today + timedelta(days=2000)).isoformat()})

        # The spending goes straight in, because through the API it would take five seconds for each one
        with SessionLocal() as db:
            accounts = dict(db.execute(select(Accounts.name, Accounts.id).where(Accounts.user_id == user_id)).all())
            categories = db.scalars(select(Categories.id).where(Categories.user_id == user_id, Categories.parent_id.is_not(None))).all()
            rows = []
            for _ in range(500):
                payee, least, most = rng.choice(PAYEES)
                rows.append({
                    "user_id": user_id, "account_id": rng.choice(list(accounts.values())), "kind": "EXPENSE",
                    "entry_date": today - timedelta(days=rng.randint(0, 365)), "entry_time": time(rng.randint(7, 22), rng.randint(0, 59)),
                    "amount": rng.randint(least, most), "payee": payee, "payee_key": payee.lower(),
                    "category_id": rng.choice(categories) if rng.random() > 0.03 else None,
                })  # fmt: skip
            rows += [
                {
                    "user_id": user_id, "account_id": accounts["HDFC"], "kind": "INCOME", "amount": 85000, "payee": "Salary",
                    "payee_key": "salary", "entry_date": today - timedelta(days=30 * month), "entry_time": time(10), "category_id": None,
                }
                for month in range(13)
            ]  # fmt: skip
            db.execute(insert(AccountEntries), rows)
            db.commit()
        assert card
    return len(numbers)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--users", type=int, default=600)
    parser.add_argument("--processes", type=int, default=os.cpu_count() or 1)
    asked = parser.parse_args()

    from sqlalchemy import func, select, text

    from app.core.security import hash_password
    from app.db.session import SessionLocal, engine
    from app.models import Users
    from app.utils.dates import today

    with SessionLocal() as db:
        if there := db.scalar(select(func.count()).select_from(Users)):
            sys.exit(f"There are {there} people in this database already. Start with an empty one.")
    add_market(today())
    print("Prices are in.", flush=True)
    password_hash = hash_password(PASSWORD)  # slow on purpose, so once for all
    engine.dispose()  # each process opens its own connections
    parts = [list(range(1, asked.users + 1))[start :: asked.processes] for start in range(asked.processes)]
    with ProcessPoolExecutor(asked.processes) as pool:
        done = sum(pool.map(add_people, parts, [password_hash] * len(parts), [today()] * len(parts)))
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as connection:
        connection.execute(text("ANALYZE"))
    print(f"{done} people are in. They log in as {email_of(1)} to {email_of(done)} with the password: {PASSWORD}")


if __name__ == "__main__":
    main()
