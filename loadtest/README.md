# Load test

People who use Kosh, played by [Locust](https://locust.io): 0 to 500 in 10 minutes, 20 minutes with all of them, and
down to 0 in 15 minutes. It runs on your own computer with a database of made-up people. **Never use the real
database**: `seed.py` and `check.sh` only take one called `kosh_load` or `kosh_load_ci`, and `locustfile.py` only asks this computer.
Nothing is fetched from Yahoo Finance or any other source during the test.

What each made-up person has is at the top of `seed.py`, and what they do at the top of `locustfile.py`.

## Run it

You need Postgres and Redis on your computer, and the app without its real settings:

```
createdb kosh_load
export DATABASE_URL=postgresql://postgres:postgres@localhost:5432/kosh_load NAV_HISTORY_DIR=/tmp/kosh_navs ENV_FILE=/dev/null
export JWT_SECRET=only-for-the-load-test-and-long-enough ADMIN_TOKEN=only-for-the-load-test ENABLE_SCHEDULER=false
for name in MFAPI_BASE_URL YAHOO_BASE_URL AMFI_NAV_URL AMFI_HISTORY_URL FUND_DATA_URL FUND_FACTS_URL EXPENSE_RATIO_URL; do export $name=http://127.0.0.1:9; done

cd backend
alembic upgrade head
python ../loadtest/seed.py --users 600        # three minutes, once
REDIS_URL=redis://localhost:6379/1 WEB_CONCURRENCY=2 FORWARDED_ALLOW_IPS=127.0.0.1 uvicorn app.main:app --port 8000
```

Put nginx in front with `frontend/nginx/default.conf.template`, as the `frontend` image does, and then, in another window:

```
pip install -r loadtest/requirements.txt
locust -f loadtest/locustfile.py --headless --html report.html --csv report
```

| Setting | Usually | What it does |
| --- | --- | --- |
| `KOSH_HOST` | `http://localhost:5173` | Where Kosh runs |
| `KOSH_USERS` | 500 | The most people at once. `seed.py` has to have made more |
| `KOSH_UP`, `KOSH_HOLD`, `KOSH_DOWN` | 10, 20, 15 | Minutes |
| `KOSH_PEOPLE` | 600 | How many `seed.py` made |
| `KOSH_MOST_MS` | off | Fail when 5% of the requests take longer |

GitHub runs a minute of it with 20 people for every pull request (`check.sh`).

## Read the report

- **GET and POST** lines are single requests. **Page** lines are the time until everything on that page was there, for the times
  when it had to ask at all. They count in the "Aggregated" line too.
- **Median** is the usual case. **95%ile** is what the slowest one in twenty waited, and says more about how Kosh feels.
- When the number of requests a second stops rising while the users still do, and the times climb, the server is full.
- `/metrics` and the `Server-Timing` header say whether the time went to the database or to Python.
