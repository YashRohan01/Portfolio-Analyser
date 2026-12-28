"""People using Kosh, for Locust. README.md in this folder says how to run it.

Each user does what a browser with the real app does: logs in, opens the dashboard, gets the pages of the menu ready
one after the other, and then opens a page every few seconds. A page asks for the same things as the real one, up to
six at a time, and doesn't ask again for what it got in the last 30 seconds. Now and then somebody adds, changes or
deletes an expense. After five to fifteen minutes they log out and somebody else comes.
"""

import logging
import math
import os
import queue
import random
import sys
import time
from datetime import date, datetime, timedelta, timezone
from urllib.parse import urlparse

from gevent.pool import Pool
from locust import FastHttpUser, LoadTestShape, between, events, task

API = os.environ.get("KOSH_API", "/api")  # empty when the backend is asked without the website in front
PASSWORD = "load test password"
PEOPLE = int(os.environ.get("KOSH_PEOPLE", 600))  # as many as seed.py made
FRESH_SECONDS = 30  # staleTime in frontend/src/main.tsx
AHEAD = os.environ.get("KOSH_AHEAD", "yes") == "yes"  # "no" for versions before the pages were loaded ahead
SLOWEST = float(os.environ.get("KOSH_MOST_MS", 0))  # fails the run when 95% take longer than this. 0 switches it off

free_people = queue.SimpleQueue()
for number in random.Random(1).sample(range(1, PEOPLE + 1), PEOPLE):
    free_people.put(number)


def minutes(name: str, usual: float) -> float:
    return float(os.environ.get(name, usual)) * 60


class UpHoldDown(LoadTestShape):
    """0 to 500 users in 10 minutes, 20 minutes with all of them, and down to 0 in 15 minutes."""

    most = int(os.environ.get("KOSH_USERS", 500))
    up, hold, down = minutes("KOSH_UP", 10), minutes("KOSH_HOLD", 20), minutes("KOSH_DOWN", 15)

    def tick(self) -> tuple[int, float] | None:
        now = self.get_run_time()
        if now < self.up:
            users = math.ceil(self.most * now / self.up)
        elif now < self.up + self.hold:
            users = self.most
        elif now < self.up + self.hold + self.down:
            users = math.floor(self.most * (1 - (now - self.up - self.hold) / self.down))
        else:
            return None
        return users, max(1.0, self.most / 60)


def today() -> date:
    return datetime.now(timezone(timedelta(hours=5, minutes=30))).date()


def pages() -> dict[str, tuple[int, list[str]]]:
    """How often each page is opened, compared with the others, and what it asks for."""
    until = today()
    month = f"since={until.replace(day=1)}&until={until}"
    fund, share, asset = "asset_type=MUTUAL_FUND", "asset_type=STOCK", "asset_type=INVESTMENT"
    index, order = "benchmark=NIFTY50", "sort=value&ascending=false&limit=30&offset=0"
    return {
        "Dashboard": (20, []),  # its own answers depend on the accounts, see `dashboard`
        "Wealth": (12, ["/wealth", "/accounts", "/wealth/timeline", f"/entries/spending?{month}", "/loans"]),
        "My portfolio": (
            15,
            [
                "/portfolio/summary",
                "/portfolio/holdings",
                "/portfolio/upcoming?limit=30&offset=0",
                "/portfolio/insights",
                f"/portfolio/timeline?{index}",
                f"/portfolio/holdings?{order}",
                "/portfolio/analysis",
                "/portfolio/allocation",
                "/portfolio/analysis/inside?group=equity",
            ],
        ),
        "Spending": (
            14,
            [f"/entries/spending?{month}", f"/entries?{month}&limit=30&offset=0", "/entries?uncategorised=true&limit=1"],
        ),
        "Goals": (4, ["/goals?limit=30&offset=0"]),
        "Accounts": (6, ["/accounts"]),
        "Recurring payments": (3, ["/recurring?limit=30&offset=0"]),
        "Mutual funds": (
            8,
            [
                f"/portfolio/summary?{fund}",
                f"/portfolio/timeline?{fund}&{index}",
                f"/portfolio/allocation?{fund}",
                "/portfolio/fund-analysis",
                "/portfolio/fund-analysis/costs",
            ],
        ),
        "Stocks and ETFs": (
            6,
            [
                f"/portfolio/summary?{share}",
                f"/portfolio/timeline?{share}&{index}",
                f"/portfolio/holdings?{share}&{order}",
                f"/portfolio/timeline/by-holding?{share}",
                "/stocks/transactions?limit=30&offset=0",
            ],
        ),
        "Other assets": (
            4,
            [
                "/investments/overview",
                f"/portfolio/timeline?{asset}&{index}",
                f"/portfolio/allocation?{asset}",
                f"/portfolio/holdings?{asset}&{order}",
                f"/portfolio/timeline/by-holding?{asset}",
            ],
        ),
        "Transactions": (7, ["/entries?limit=30&offset=0"]),
        "Holdings analysis": (
            3,
            [
                "/portfolio/analysis",
                "/portfolio/analysis/inside?group=equity",
                "/portfolio/analysis/inside?group=equity&limit=30&offset=0",
            ],
        ),
        "Family portfolio": (2, ["/family", "/family/privacy?limit=30&offset=0"]),
        "Categories": (2, ["/categories"]),
        "Statements": (2, ["/statements?limit=30&offset=0"]),
        "Activity": (2, ["/activity?limit=30&offset=0"]),
    }


class Person(FastHttpUser):
    host = os.environ.get("KOSH_HOST", "http://localhost:5173")
    wait_time = between(5, 15)
    pool_manager = None

    def on_start(self) -> None:
        self.pool = Pool(6)  # a browser asks one server for six things at once
        self.number = None
        self.arrive()

    def on_stop(self) -> None:
        if self.number is not None:
            free_people.put(self.number)
            self.number = None

    # ---------- Asking ----------

    def ask(self, path: str, method: str = "GET", **more):
        """Answers with None when it failed. The numbers of all people and rows are listed under one name."""
        with self.client.request(
            method,
            f"{API}{path}",
            name=more.pop("name", path.partition("?")[0]),
            headers={"X-Forwarded-For": self.address, "Accept-Encoding": "gzip", **self.token},
            catch_response=True,
            **more,
        ) as answer:
            if answer.status_code == 401 and self.token and not path.startswith("/auth"):
                answer.failure("The session ended")
                self.token = {}
                return None
            if not 200 <= answer.status_code < 300:
                answer.failure(f"{answer.status_code}: {(answer.text or '')[:80]}")
                return None
            answer.success()
            if method == "GET":
                self.known[path] = time.monotonic()
            return answer

    def is_known(self, path: str) -> bool:
        return time.monotonic() - self.known.get(path, -math.inf) < FRESH_SECONDS

    def open(self, name: str, paths: list[str]) -> None:
        """Everything a page asks for. "Page" in the report is the time until its last answer is there."""
        self.here = name
        wanted = [path for path in paths if not self.is_known(path)]
        if not wanted:
            return
        start = time.perf_counter()
        answers = list(self.pool.imap_unordered(self.ask, wanted))
        self.environment.events.request.fire(
            request_type="Page",
            name=name,
            response_time=(time.perf_counter() - start) * 1000,
            response_length=0,
            exception=None if all(answer is not None for answer in answers) else RuntimeError("Something on the page failed"),
        )

    # ---------- What people do ----------

    def arrive(self) -> None:
        self.on_stop()
        self.number = free_people.get()
        self.address = f"10.{self.number // 65536}.{self.number // 256 % 256}.{self.number % 256}"
        self.token, self.known = {}, {}
        self.leaves_at = time.monotonic() + random.uniform(300, 900)
        self.pages = pages()
        self.ask("/auth/config")
        login = self.ask(
            "/auth/login", "POST", data={"username": f"load{self.number}@example.com", "password": PASSWORD}
        )
        if login is None:
            return
        self.token = {"Authorization": f"Bearer {login.json()['access_token']}"}
        self.ask("/users/me")
        for path in ("/voice", "/investments/kinds", "/accounts"):
            found = self.ask(path)
        accounts = found.json() if found is not None else []
        own = [account["id"] for account in accounts if account["type"] != "CREDIT_CARD"]
        self.accounts = [account["id"] for account in accounts]
        until = today()
        period = f"since={until - timedelta(days=29)}&until={until}"
        self.dashboard = [
            "/accounts",
            "/categories",
            f"/entries/spending?{period}",
            f"/accounts/trend?{''.join(f'account_id={ref}&' for ref in own)}{period}",
            "/entries?limit=8",
            "/accounts/planned",
            "/goals?limit=3",
        ]
        self.open("Dashboard", self.dashboard)
        if AHEAD:
            time.sleep(1.5)
            for _, paths in self.pages.values():
                for path in paths:
                    if not self.is_known(path):
                        self.ask(path)

    @task(94)
    def look(self) -> None:
        if not self.token or time.monotonic() > self.leaves_at:
            if self.token:
                self.ask("/auth/logout", "POST")
            return self.arrive()
        name = random.choices(list(self.pages), [often for often, _ in self.pages.values()])[0]
        self.open(name, self.dashboard if name == "Dashboard" else self.pages[name][1])

    @task(6)
    def spend(self) -> None:
        """Adds an expense, and sometimes corrects it or takes it back. Then the open page loads again."""
        if not self.token or not self.accounts:
            return
        entry = {
            "kind": "EXPENSE",
            "account_id": random.choice(self.accounts),
            "entry_date": str(today()),
            "amount": str(random.randint(20, 900)),
            "payee": random.choice(["Swiggy", "Zomato", "Uber", "Corner shop"]),
        }
        added = self.ask("/entries", "POST", json=entry)
        self.reload()
        if added is None or random.random() < 0.5:
            return
        time.sleep(random.uniform(4, 10))
        path, name = f"/entries/{added.json()['id']}", "/entries/{id}"
        if random.random() < 0.5:
            self.ask(path, "PUT", json={**entry, "amount": "77"}, name=name)
        else:
            self.ask(path, "DELETE", name=name)
        self.reload()

    def reload(self) -> None:
        self.known.clear()
        here = getattr(self, "here", "Dashboard")
        self.open(here, self.dashboard if here == "Dashboard" else self.pages[here][1])


@events.test_start.add_listener
def _only_here(environment, **_) -> None:
    """This is far too much for somebody else's server, and for the one real people use."""
    if urlparse(environment.host or Person.host).hostname not in ("localhost", "127.0.0.1", "::1"):
        logging.error("The load test only runs against this computer.")
        sys.exit(1)


@events.quitting.add_listener
def _judge(environment, **_) -> None:
    total = environment.stats.total
    slow = total.get_response_time_percentile(0.95) or 0
    if total.fail_ratio > 0.01:
        logging.error("More than 1%% of the requests failed: %.2f%%", total.fail_ratio * 100)
        environment.process_exit_code = 1
    elif SLOWEST and slow > SLOWEST:
        logging.error("5%% of the requests took longer than %.0f ms. At most %.0f is allowed.", slow, SLOWEST)
        environment.process_exit_code = 1
