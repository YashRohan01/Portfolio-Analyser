# Kosh: project guide

> Written 10 Dec 2026. This guide covers the plan only. It contains no application code.

## Contents

1. [What we are building](#1-what-we-are-building)
2. [Project structure for a full stack app](#2-project-structure-for-a-full-stack-app)
3. [What each folder means](#3-what-each-folder-means)
4. [How a request moves through the backend](#4-how-a-request-moves-through-the-backend)
5. [Phase 1: backend APIs and checking the data](#5-phase-1-backend-apis-and-checking-the-data)
6. [Database design (ER diagram)](#6-database-design-er-diagram)
7. [Connecting the backend to Supabase Postgres](#7-connecting-the-backend-to-supabase-postgres)
8. [Is Supabase free forever?](#8-is-supabase-free-forever)
9. [Things to fix in the current code](#9-things-to-fix-in-the-current-code)
10. [Database setup: migrations vs manual, and where the schema lives](#10-database-setup-migrations-vs-manual-and-where-the-schema-lives)
11. [Deployment: Render + Supabase (free)](#11-deployment-render--supabase-free)

---

## 1. What we are building

A portfolio tracker for mutual funds. A user records lump sum purchases and SIPs, and the app shows:

- **Invested amount:** how much money went in.
- **Current value:** units held × latest NAV.
- **Gain / loss:** current value − invested amount.

**Stack**

| Layer | Choice | Why |
|---|---|---|
| Backend framework | FastAPI | Fast, async, and generates API docs automatically at `/docs` |
| Data validation | Pydantic | Checks request and response data |
| ORM | SQLAlchemy | Lets you work with database tables as Python classes |
| Migrations | Alembic | Keeps a versioned history of database schema changes |
| Database | PostgreSQL on Supabase | Managed Postgres with a free tier |
| Fund data | mfapi.in | Free API for Indian mutual fund NAVs |
| NAV history | CSV files in `backend/data/nav/` | Keeps the database small (see Section 6.1) |
| Frontend | *(later)* | Out of scope for now |

---

## 2. Project structure for a full stack app

This is the **target** layout. Only the `backend/` part matters for now. `frontend/` gets added later.

```
Portfolio Analyser/
│
├── backend/                    ← all server-side (Python) code
│   ├── app/                    ← the actual application package
│   │   ├── main.py             ← entry point: creates the FastAPI app and attaches routers
│   │   ├── dependencies.py     ← shared Depends(): DB session, logged-in user, admin check
│   │   │
│   │   ├── core/               ← app-wide settings and shared building blocks
│   │   │   ├── config.py       ← reads .env (DATABASE_URL, secrets, etc.)
│   │   │   └── security.py     ← password hashing, JWT tokens, admin token check
│   │   │
│   │   ├── db/                 ← database connection setup
│   │   │   ├── session.py      ← engine, SessionLocal, get_db()
│   │   │   └── base.py         ← Base class + imports all models (Alembic needs this)
│   │   │
│   │   ├── models/             ← SQLAlchemy models = DATABASE TABLES
│   │   │   ├── user.py
│   │   │   ├── mutual_fund.py
│   │   │   ├── sip.py
│   │   │   ├── transaction.py
│   │   │   └── holding.py
│   │   │
│   │   ├── schemas/            ← Pydantic schemas = SHAPE OF API INPUT/OUTPUT
│   │   │   ├── user.py
│   │   │   ├── transaction.py
│   │   │   ├── sip.py
│   │   │   └── portfolio.py
│   │   │
│   │   ├── routers/            ← API endpoints (URLs), grouped by feature
│   │   │   ├── users.py
│   │   │   ├── mutual_funds.py
│   │   │   ├── transactions.py
│   │   │   ├── sips.py
│   │   │   └── portfolio.py
│   │   │
│   │   ├── services/           ← business logic (calculations and rules)
│   │   │   ├── holding_service.py     ← updates holdings when a transaction is added
│   │   │   ├── sip_service.py         ← generates SIP installments
│   │   │   ├── nav_service.py         ← looks up a NAV for a date from the fund's CSV
│   │   │   └── portfolio_service.py   ← works out invested vs current value
│   │   │
│   │   ├── clients/            ← code that talks to OUTSIDE services
│   │   │   └── mfapi_client.py ← fetches fund list and NAVs from mfapi.in
│   │   │
│   │   └── utils/              ← small helpers (date handling, rounding, etc.)
│   │
│   ├── alembic/                ← migration scripts (auto-created by `alembic init`)
│   ├── alembic.ini             ← Alembic config
│   ├── scripts/                ← one-off / scheduled jobs (seed fund list, refresh NAVs)
│   ├── tests/                  ← automated tests (pytest)
│   ├── data/                   ← local data files (git-ignored)
│   │   └── nav/                ← NAV history: one CSV per fund, named {scheme_code}.csv
│   ├── requirements.txt        ← Python dependencies
│   ├── .python-version         ← Python version Render should use (e.g. 3.12)
│   ├── .env                    ← YOUR secrets (never commit)
│   └── .env.example            ← same keys as .env but with dummy values (commit this)
│
├── frontend/                   ← (later) React / Next.js / etc. UI code
│
├── docs/                       ← documentation like this file
├── .github/
│   └── workflows/              ← GitHub Actions (daily NAV refresh, Section 11)
├── .gitignore                  ← files git should not track
└── README.md                   ← what the project is + how to run it
```

---

## 3. What each folder means

### Top level

| Folder / file | What it is | Plain-English meaning |
|---|---|---|
| `backend/` | Server code | The part that runs on a server, talks to the database and returns JSON. Users never see this code. |
| `frontend/` | Client code | The part that runs in the user's browser: buttons, charts, pages. It calls the backend's APIs. |
| `docs/` | Documentation | Notes, designs and guides like this one. |
| `.github/workflows/` | Automation | Jobs GitHub runs for you on a schedule or on every push (here, the daily NAV refresh). |
| `README.md` | Project intro | The first thing anyone reads: what the project is and how to run it. |
| `.gitignore` | Git exclusions | Tells git to ignore files such as `.venv`, `.env` and `__pycache__`. |

> **Why separate `backend/` and `frontend/`?** They use different languages, different dependencies (`requirements.txt` vs `package.json`) and are deployed separately. Keeping them apart stops them from getting tangled.

### Inside `backend/app/`

| Folder | Holds | Rule of thumb |
|---|---|---|
| `main.py` | App creation and router registration | Keep it tiny. It only wires things together. |
| `core/` | Config and security | Anything the *whole* app needs (settings, secrets, auth helpers). Pure Python: no database, no request objects. |
| `dependencies.py` | Shared `Depends()` | What endpoints *ask for*: a DB session, the logged-in user, "is this the admin job?". Connects `core/`, `db/` and `models/` for the routers. |
| `db/` | DB engine and session | The only place that knows *how* to connect to Postgres. |
| `models/` | **Tables** (SQLAlchemy) | One class = one table. Describes columns, keys and relationships. |
| `schemas/` | **API data shapes** (Pydantic) | Describes what the client sends and gets back. Validation rules go here. |
| `routers/` | **Endpoints** | Receive a request, call a service and return the result. Keep logic thin. |
| `services/` | **Business logic** | Calculations and rules, such as "on a BUY, add units to holdings" and "current value = units × NAV". |
| `clients/` | **External APIs** | Wrappers around mfapi.in. If the API changes, you fix only this folder. |
| `utils/` | Helpers | Small reusable functions with no business meaning. |

### Models vs schemas (the most common beginner confusion)

|  | `models/` (SQLAlchemy) | `schemas/` (Pydantic) |
|---|---|---|
| Represents | A row in a database table | JSON going in or out of an API |
| Used by | The database layer | Routers (request/response) |
| Example | `Transaction` table with `id`, `user_id`, `units`, … | `TransactionCreate` (what the client sends: no `id`, no `units`) and `TransactionOut` (what you return) |

They look similar but serve different purposes. For example, a password hash lives in the model but must **never** appear in an output schema.

### `core/security.py` vs `dependencies.py`

| | `core/security.py` | `dependencies.py` |
|---|---|---|
| Knows about | Only passwords, tokens and settings | The database, models and FastAPI requests |
| Example | `decode_access_token(token)` → payload or `TokenError` | `get_current_user()` → reads the `Authorization` header, decodes the token, loads the `User` from the DB, returns 401 if anything fails |
| Used by | `dependencies.py`, `routers/auth.py` | Every router, through `Depends()` / the `CurrentUser`, `DbSession` types |
| Why separate | Pure functions are easy to test and reuse in scripts | Request-time glue belongs in one shared place, not copied into each router |

Why it isn't in `routers/`: every router needs it. Why it isn't in `core/`: it depends on the database and models, and `core/` must not. On larger projects it's often called `api/deps.py`; the name doesn't matter, but there should be exactly one.

### Other backend folders

| Folder | What it is |
|---|---|
| `alembic/` | Migration history. Every time you change a model, you generate a migration, which is a small script that changes the real database. That gives you version control for your tables. |
| `scripts/` | Jobs you run by hand or on a schedule, like "download all fund names into `mutual_funds`" or "refresh today's NAVs". |
| `tests/` | Automated tests that check your APIs and calculations still work. |
| `data/` | Local data files. `data/nav/` holds one NAV history CSV per fund (Section 6.1). Git-ignore the whole folder. |

---

## 4. How a request moves through the backend

Example: the user adds a lump sum purchase.

```
Client (Swagger UI / Postman / later the frontend)
   │  POST /transactions   { scheme_code, amount, txn_date, txn_type }
   ▼
routers/transactions.py      → receives the request
   │
   ▼
dependencies.py              → Depends(): reads the Bearer token → logged-in user (401 if invalid)
   │                            and opens a DB session for this request
   │
   ▼
schemas/transaction.py       → Pydantic validates it (amount > 0? date not in future?)
   │                            ❌ invalid → FastAPI returns 422 automatically
   ▼
services/holding_service.py  → business logic:
   │                            1. find NAV for txn_date (services/nav_service.py reads
   │                               data/nav/{scheme_code}.csv; downloads it from mfapi if missing)
   │                            2. units = (amount − stamp duty) / nav
   │                            3. insert into transactions
   │                            4. update holdings (units, invested_amount, avg_nav)
   ▼
models/ + db/session.py      → SQLAlchemy writes to Postgres (Supabase)
   │
   ▼
schemas/transaction.py       → response shaped by the output schema
   │
   ▼
Client receives JSON
```

---

## 5. Phase 1: backend APIs and checking the data

The goal of this phase: **no frontend.** Build the APIs and check that the data stored is correct.

### 5.1 Build order

Build in this order. Each step depends on the previous one.

| # | Step | Done when… |
|---|---|---|
| 1 | Restructure folders (Section 2) and fix the issues in Section 9 | `uvicorn` starts without import errors |
| 2 | Connect to Supabase (Section 7) | App starts and a test query succeeds |
| 3 | Set up Alembic | `alembic upgrade head` runs cleanly |
| 4 | Create models and the first migration | Tables visible in the Supabase Table Editor |
| 5 | Mutual fund master sync (mfapi → `mutual_funds`) | Search by name returns rows from **your DB** |
| 5b | NAV CSV download + NAV lookup for a date (Section 6.1) | Looking up a fund + date returns the right NAV, including weekends and holidays |
| 6 | Users (basic create/get; auth later) | Can create a user |
| 7 | Lump sum transactions (BUY/SELL) and holdings update | Holdings row correct after each txn |
| 8 | SIPs (create/pause/stop) and installment generation | Installments appear as transactions with `sip_id` |
| 9 | Daily NAV refresh job | Today's NAV is added to each held fund's CSV and `mutual_funds.latest_nav` updates |
| 10 | Portfolio summary (invested vs current) | Numbers match a manual calculation |
| 11 | Auth (JWT, using `passlib` and `python-jose`, already in requirements) | Endpoints need a login |

### 5.2 Suggested endpoints

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/users` | Create a user |
| `GET` | `/users/{id}` | Get a user |
| `GET` | `/mf/search?q=` | Search funds (from your DB, not live mfapi) |
| `GET` | `/mf/{scheme_code}` | Fund details + latest NAV |
| `POST` | `/mf/sync` | (admin) Pull the fund list from mfapi |
| `POST` | `/transactions` | Add a lump sum BUY / SELL |
| `GET` | `/transactions?scheme_code=` | List a user's transactions |
| `DELETE` | `/transactions/{id}` | Remove a wrong entry (must recalculate holdings) |
| `POST` | `/sips` | Create a SIP |
| `PATCH` | `/sips/{id}` | Pause / stop / change amount |
| `GET` | `/sips` | List a user's SIPs |
| `GET` | `/sips/{id}/installments` | Transactions generated by that SIP |
| `GET` | `/portfolio/holdings` | Per-fund: units, invested, current, gain |
| `GET` | `/portfolio/summary` | Totals across all funds |

### 5.3 How to check data validity

There are three layers of protection. Use all of them.

**Layer 1: API validation (Pydantic schemas)**

Reject bad input before it reaches the database:

- `amount` > 0
- `txn_date` not in the future
- `txn_type` only `BUY` or `SELL`
- SIP `frequency` only `MONTHLY` / `WEEKLY` (whatever you support)
- `sip_day` between 1 and 28. Use 28, not 31, so February works.
- `scheme_code` must exist in `mutual_funds`

**Layer 2: database constraints (final safety net)**

Even if the API has a bug, the database refuses bad data:

- `NOT NULL` on required columns
- `UNIQUE (user_id, scheme_code)` on `holdings`
- `CHECK (amount > 0)`, `CHECK (units > 0)`, `CHECK (total_units >= 0)`
- `CHECK (txn_type IN ('BUY','SELL'))`
- Foreign keys on every `*_id` / `scheme_code` column
- Use `NUMERIC` for money and units, **never** `float` (floats cause rounding errors)

**Layer 3: manual checks while testing**

| Check | How |
|---|---|
| Try every endpoint | Run the server, open `http://127.0.0.1:8000/docs` (Swagger UI) and use "Try it out" |
| Send bad input on purpose | Negative amount, future date, unknown scheme → you should get **422** or **400**, not 500 |
| See what was stored | Supabase dashboard → **Table Editor** or **SQL Editor** |
| NAV is correct | Compare the NAV saved on a transaction with mfapi.in or the AMC website for the same date |
| Holiday dates | Add a transaction dated on a Saturday or a market holiday → it should use the next working day's NAV |
| CSV is the right shape | Open one file in `data/nav/`: dates in `yyyy-mm-dd`, oldest first, no duplicate dates, no blank NAVs |
| Units are correct | `units = (amount − stamp duty) / nav`. The duty is 0.005% since 1 July 2020. Check one or two by hand. |
| Holdings match transactions | For one user + fund: sum of BUY units − SELL units should equal `holdings.total_units` |
| Invested amount is correct | After a SELL, invested should drop by `units_sold × avg_nav` (not by the sale amount) |
| SIP installments | A monthly SIP started 3 months ago should have about 3 linked transactions |
| Can't sell more than you hold | A SELL larger than `total_units` must be rejected |

> **Tip:** Keep a small spreadsheet with 2–3 funds and a few transactions worked out by hand. Enter the same data through the API and compare. If the numbers differ, something is wrong.

---

## 6. Database design (ER diagram)

```mermaid
erDiagram
    USERS ||--o{ HOLDINGS : owns
    USERS ||--o{ SIPS : sets_up
    USERS ||--o{ TRANSACTIONS : makes
    MUTUAL_FUNDS ||--o{ HOLDINGS : held_in
    MUTUAL_FUNDS ||--o{ SIPS : for
    MUTUAL_FUNDS ||--o{ TRANSACTIONS : of
    SIPS ||--o{ TRANSACTIONS : generates

    USERS {
        int id PK
        string email UK
        string password_hash
        string name
        timestamp created_at
    }
    MUTUAL_FUNDS {
        int scheme_code PK "from mfapi.in"
        string scheme_name
        string fund_house
        string category
        decimal latest_nav "cached, refreshed daily"
        date latest_nav_date
    }
    SIPS {
        int id PK
        int user_id FK
        int scheme_code FK
        decimal amount
        string frequency
        int sip_day
        date start_date
        date end_date "nullable"
        string status "ACTIVE / PAUSED / STOPPED"
    }
    TRANSACTIONS {
        int id PK
        int user_id FK
        int scheme_code FK
        int sip_id FK "nullable, null = lump sum"
        string txn_type "BUY / SELL"
        date txn_date
        decimal amount
        decimal nav "copied from the CSV when the row is added"
        decimal units
    }
    HOLDINGS {
        int id PK
        int user_id FK
        int scheme_code FK
        decimal total_units
        decimal invested_amount
        decimal avg_nav
        timestamp updated_at
    }
```

**Key ideas**

- `TRANSACTIONS` is the **source of truth**. A lump sum has `sip_id = NULL`. A SIP installment has a `sip_id`.
- `HOLDINGS` is a **summary kept on purpose** for read speed. It is updated on every transaction write and can always be rebuilt from `TRANSACTIONS`.
- **Invested** is stored in `HOLDINGS.invested_amount`. **Current** is worked out on read as `total_units × latest_nav`. Never store it, because it goes stale.
- NAV history is **not** a table. It lives in CSV files (Section 6.1). The database only keeps `latest_nav` per fund and the NAV used by each transaction.
- Indexes: `UNIQUE holdings(user_id, scheme_code)`, `transactions(user_id, scheme_code, txn_date)`, `transactions(sip_id)`.

### 6.1 NAV history in CSV files

**Decision (10 Dec 2026):** NAV history is stored as CSV files, not in the database. When a transaction is added, its NAV is looked up from the CSV.

**How it works**

- **One file per fund:** `backend/data/nav/{scheme_code}.csv` with two columns, `date,nav`, sorted oldest first. One small file per fund keeps lookups quick. A single CSV for every fund would be very large and slow to search.
- **Selling:** the oldest units count as sold first, as fund houses and brokers count them (`calculations/ledger.py`). What is invested is then what was paid for the units that are left.
- **Adding a transaction:** read that fund's CSV, find the NAV for `txn_date`, take the stamp duty out of what was paid (0.005% since 1 July 2020, in `calculations/stamp_duty.py`), work out `units = (amount − stamp duty) / nav`, and save both `nav` and `units` **on the transaction row**. After that, the transaction never needs the CSV again. Past records stay correct even if the CSV is deleted or re-downloaded.
- **Missing CSV:** download the fund's full history from mfapi (`https://api.mfapi.in/mf/{scheme_code}`) and save it. That makes the `nav/` folder a **cache** you can delete and rebuild at any time.
- **Current value:** comes from `mutual_funds.latest_nav` in the database (one number per fund), which the daily refresh job updates. Portfolio reads never touch the CSVs, which keeps the read-heavy part fast.
- **Daily refresh:** for each fund someone holds, add the newest NAV to its CSV and update `latest_nav`.

**Rules to decide up front**

| Situation | Suggested rule |
|---|---|
| No NAV on `txn_date` (weekend / market holiday) | Use the **next** available NAV after that date. This matches how fund houses allot units for money received on a non-working day. |
| No later NAV exists yet (for example, today's NAV isn't published) | Reject the transaction for now, or save it as "pending" and fill in NAV/units later. |
| `txn_date` is before the fund's first NAV | Reject it. |
| mfapi date format | mfapi sends dates as `dd-mm-yyyy`, newest first. Convert to `yyyy-mm-dd` and sort oldest first when saving, so lookups are simple. |
| Units on your statement differ slightly from `amount / nav` | Normal: stamp duty (0.005% on purchases) and the cut-off time (money received after the cut-off gets the next day's NAV) change the real units. A SIP that began before August 2009 also paid an entry load, usually 2.25% on top of the NAV, on every purchase until 15 April 2019 (`calculations/entry_load.py`, set on the SIP). Let the user optionally enter the units from their statement, and use the CSV calculation only when they don't. |

**Things to watch out for**

- **Disk size:** the full history of every fund on mfapi would likely run past a GB as CSV. Download funds **on demand** (when someone first adds a transaction for that fund), not all at once.
- **Never commit the CSVs to git.** `data/` should be git-ignored. GitHub rejects files over 100 MB, and the repo would get huge.
- **Hosting:** many free hosting services wipe the server's disk on every redeploy or restart. That's fine here because the CSVs are a cache and get re-downloaded. The first request after a wipe is just slower.
- **Half-written files:** if the refresh job is writing a CSV while a request reads it, the request could read a broken file. Write to a temporary file first, then rename it over the old one. A rename happens all at once.
- **mfapi going down:** if a CSV is missing and mfapi is unreachable, the transaction can't get a NAV. Return a clear error (for example, 503 "NAV source unavailable") instead of a 500.

---

## 7. Connecting the backend to Supabase Postgres

Supabase is a hosted **PostgreSQL** database with extra features. Your backend connects to it like any Postgres database, through SQLAlchemy and `psycopg2`. You do **not** need the Supabase Python SDK.

### Step 1: Create the project

1. Sign up at [supabase.com](https://supabase.com) and click **New project**.
2. Pick a **region close to where the backend runs**. If you deploy on Render (Section 11), choose **Singapore**, because that's Render's closest region to India and the app and database should sit in the same region. For a dev-only project, Mumbai is also fine.
3. Set a **database password**. Save it in a password manager, because you need it in the connection string.
   - A password with only letters and numbers is easiest. Characters like `@`, `#`, `/` or `:` must be URL-encoded in the connection string (for example, `@` becomes `%40`), or the connection fails.
4. Wait about 2 minutes for the project to start.

### Step 2: Get the connection string

1. In the project dashboard, click the **Connect** button at the top.
2. You'll see three options:

| Option | Port | Network | Use it when |
|---|---|---|---|
| **Direct connection** | 5432 | IPv6 only (IPv4 is a paid add-on) | Your network supports IPv6. Many home networks don't, so it may fail. |
| **Session pooler** ✅ | 5432 | IPv4 + IPv6 | **Recommended for you.** Long-running server (FastAPI/uvicorn), works on any network. |
| **Transaction pooler** | 6543 | IPv4 + IPv6 | Serverless hosting (Vercel/Lambda). Needs extra SQLAlchemy settings (`NullPool`, no prepared statements). Skip for now. |

3. Choose **Session pooler** and copy the **URI**. It looks like this (placeholders in brackets):

```
postgresql://postgres.[PROJECT-REF]:[YOUR-PASSWORD]@aws-0-[REGION].pooler.supabase.com:5432/postgres
```

Note that the username is `postgres.[PROJECT-REF]`, not just `postgres`. That is how the pooler knows which project you mean.

### Step 3: Put it in `.env`

Your `.env` file (already git-ignored, keep it that way):

```
DATABASE_URL=postgresql://postgres.[PROJECT-REF]:[YOUR-PASSWORD]@aws-0-[REGION].pooler.supabase.com:5432/postgres?sslmode=require
```

- `?sslmode=require` forces an encrypted connection.
- Also create `.env.example` with the **same key but a fake value** and commit that, so others know which variables are needed.

Your existing `app/database.py` already reads `DATABASE_URL` from `.env` and uses `pool_pre_ping=True` (good: it re-checks dead connections). **No code change is needed to connect.**

### Step 4: Create tables with Alembic (not by hand)

Alembic is already in `requirements.txt`. The workflow:

```powershell
alembic init alembic
```

Then edit `alembic/env.py` so that it:

- reads `DATABASE_URL` from `.env`
- sets `target_metadata = Base.metadata` (after importing all your models)

After that, every time you change a model:

```powershell
alembic revision --autogenerate -m "describe the change"
```

```powershell
alembic upgrade head
```

Always open the generated migration file and read it before running `upgrade`. Autogenerate is good but not perfect.

See **Section 10** for the full workflow, what autogenerate misses, and why you shouldn't create tables by hand in the dashboard.

### Step 5: Verify

- Supabase dashboard → **Table Editor**: your tables should appear under the `public` schema.
- Supabase → **SQL Editor**: run `select * from alembic_version;` to see the current migration.

### Step 6: Security settings to know about

- **Row Level Security (RLS):** Supabase automatically exposes tables in the `public` schema through its own REST API (the "Data API"), reachable with the public `anon` key. Your FastAPI app doesn't use that API, so either:
  - **enable RLS** on every table with no policies. Your backend connects as the `postgres` role, which bypasses RLS, so your app keeps working while the public API is locked out. Or:
  - **turn off the Data API** in Project Settings → API.

  Supabase's dashboard will warn you about tables without RLS. Don't ignore it.
- Never commit `.env` and never put the DB password in code.
- The `service_role` key is effectively full admin access. Never ship it to a frontend.

---

## 8. Is Supabase free forever?

**Short answer:** The Free plan has **no expiry date**, but it is **free with limits**. Treat it as fine for learning and development, not as guaranteed forever. Supabase can change its plans at any time.

**Free plan limits (as of Dec 2026, check [supabase.com/pricing](https://supabase.com/pricing) for current numbers):**

| Limit | Free plan | What it means for this project |
|---|---|---|
| Database size | **500 MB** per project | Plenty, because NAV history is kept in CSV files, not the database (see below). |
| Active projects | **2** | Exactly enough for one **dev** and one **prod** project (Section 10). |
| Inactivity pause | Paused after **1 week** of no activity | Your app stops working until you click **Restore** in the dashboard. Data is kept. |
| Automatic backups | **Not included** | Take your own backups (see below). |
| Egress (data out) | ~5 GB / month | Fine for personal use. |
| CPU / RAM | Shared CPU, ~500 MB RAM | Fine for development. |
| Upgrade | **Pro is $25/month** | 8 GB database, no pausing, daily backups. |

### Why 500 MB is enough

NAV history lives in CSV files on the server (Section 6.1), not in Supabase. The database only holds users, funds, SIPs, transactions and holdings, which stays in the low MBs for personal use. Keep an eye on usage in Supabase → **Project Settings → Usage** anyway.

### Backups (since the free plan has none)

Take a manual dump now and then (needs PostgreSQL client tools installed):

```powershell
pg_dump "YOUR_DATABASE_URL" -F c -f backup.dump
```

Store the `.dump` file outside the repo (and don't commit it).

### If the project pauses

Open the Supabase dashboard → your project → **Restore**. It takes a few minutes. Your data is not deleted. Any regular traffic (for example, a scheduled daily NAV refresh job) usually keeps the project active.

---

## 9. Things to fix in the current code

These are problems found in the current files. They are listed here only. Nothing has been changed.

| File | Problem | Fix |
|---|---|---|
| `.gitignore` | `__pycahce__` is misspelled, so `__pycache__` folders **are not ignored** | Change it to `__pycache__/` and also add `*.pyc` and `data/` |
| `app/models.py` | `from database import base` (lowercase), but `database.py` defines `Base` (capital B) | Import `Base`. This will error once models.py is used. |
| `app/main.py`, `app/models.py` | Imports like `from routers import …` only work when you run from **inside** `app/` | After restructuring, use `from app.routers import …` and run `uvicorn app.main:app --reload` from `backend/` |
| `app/routers/mutual_funds.py` | Uses `requests` (blocking) inside `async def`. This freezes the whole server while waiting for mfapi. | Either make those endpoints plain `def` (FastAPI runs them in a thread), or use an async HTTP client like `httpx` |
| `app/routers/mutual_funds.py` | Calls mfapi on every search. That is slow and depends on a third-party API staying up. | Sync the fund list into the `mutual_funds` table once, then search **your DB** |
| `app/all mutual funds.csv` | Data file inside the code folder, and the space in the filename is awkward | Move it to `backend/data/all_mutual_funds.csv` (git-ignored) |
| `requirements.txt` | Package `dotenv` | The correct package is `python-dotenv`. The one named `dotenv` is a different, unmaintained package. |
| `requirements.txt` | No versions pinned (except bcrypt) | Pin versions (`pip freeze > requirements.txt`) so installs are repeatable |
| Repo | No `README.md`, no `.env.example` | Add both |
| Git | The repo has no commits yet, and the local branch is `master` while GitHub defaults to `main` | Pick one name (`main` is the common choice) before the first push |

---

## 10. Database setup: migrations vs manual, and where the schema lives

### Short answer

**Use Alembic migrations. Don't create or change tables by hand in the Supabase dashboard.**

|  | Manually in Supabase (Table Editor / SQL Editor) | Alembic migrations |
|---|---|---|
| Speed for the first table | Fastest: click and done | A bit slower: write the model, generate, apply |
| Record of what changed | None. The only record is the live database. | Every change is a numbered file in git |
| Second database (dev → prod) | Repeat every click by hand and hope nothing is missed | Run one command against the other database |
| Starting over / rebuilding | Rebuild from memory | Run `alembic upgrade head` on an empty database |
| Python models match the DB? | Easily drift apart, causing confusing errors | Models and DB move together |
| Undoing a change | Hard | `alembic downgrade -1` |

Use the dashboard only for **looking** at data and running read-only queries. Use migrations for **changing** the structure.

### Where the ultimate schema lives

The schema lives **in your code, in git**. The Supabase database is just the result of applying it.

```
backend/app/models/*.py        ← 1. SOURCE OF TRUTH: what the schema should be
          │  alembic revision --autogenerate
          ▼
backend/alembic/versions/*.py  ← 2. HISTORY: the ordered steps that build it
          │  alembic upgrade head
          ▼
Supabase DEV database          ← 3. RESULT (test here first)
          │  same command, prod DATABASE_URL
          ▼
Supabase PROD database         ← 3. RESULT (live app)
```

| Where | Role | In git? |
|---|---|---|
| `backend/app/models/` | **The schema.** Tables, columns, keys and constraints, as Python classes. | ✅ Yes |
| `backend/alembic/versions/` | **How to get there.** Running them all in order on an empty DB gives the current schema. | ✅ Yes |
| `alembic_version` table in each DB | Records which migration that database is on | — (lives in the DB) |
| Supabase databases | The result. Never edit their structure directly. | ❌ No |
| ER diagram (Section 6) | A picture for humans. Update it when models change. | ✅ Yes (this doc) |
| `docs/schema.sql` (optional) | A read-only snapshot for browsing, made with `pg_dump --schema-only`. Not used to build anything. | ✅ Optional |

### One-time setup

1. Create **two** Supabase projects (the free plan allows 2 active): `portfolio-dev` and `portfolio-prod`.
2. Put the **dev** connection string in your local `.env`. The prod one goes only into Render (Section 11).
3. Run `alembic init alembic` inside `backend/`.
4. Edit `alembic/env.py` so it reads `DATABASE_URL` from the environment and uses `Base.metadata` with all models imported. Don't put the URL in `alembic.ini`, because that file is committed.
5. Write the models, then generate and apply the first migration (steps below).
6. Check the tables in the dev project's **Table Editor**.

### Every time you change the schema

1. Change the model in `backend/app/models/`.
2. Generate a migration:

   ```powershell
   alembic revision --autogenerate -m "add status to sips"
   ```

3. **Open the new file in `alembic/versions/` and read it.** Fix anything autogenerate got wrong (see the list below).
4. Apply it to dev:

   ```powershell
   alembic upgrade head
   ```

5. Test the APIs against dev.
6. Commit the model change **and** the migration file together.
7. Deploy. Prod is upgraded automatically on startup (Section 11), or you can run the same command with the prod URL.

### What autogenerate misses (add these by hand in the migration file)

| Change | What happens | What to do |
|---|---|---|
| `CHECK` constraints (for example, `amount > 0`) | Not detected | Add the create/drop constraint lines to the migration yourself |
| Renaming a table or column | Seen as "drop old + add new", which **deletes the data** | Replace with a rename operation |
| Enabling Row Level Security (Section 7, Step 6) | Not detected | Add an `ALTER TABLE … ENABLE ROW LEVEL SECURITY` statement for each new table |
| Postgres enum changes, some server defaults | Not always detected | Check the file and edit as needed |

### Rules

- **Never edit a migration that has already run on prod.** Write a new one instead.
- **Never change table structure in the Supabase dashboard.** If you experimented there, either undo it or copy the change into the models and generate a migration.
- **Use one migration tool only.** Supabase has its own CLI migrations (`supabase/migrations/*.sql`). Don't use them alongside Alembic. For a Python backend, stick with Alembic.
- **Migrations are for structure, not data.** Loading the fund list (`/mf/sync`) or NAV CSVs is done by scripts or endpoints, not by migrations.
- Autogenerate only looks at the `public` schema by default. That's what you want: Supabase's own `auth` and `storage` schemas should be left alone.

---

## 11. Deployment: Render + Supabase (free)

> **Not used.** Kosh runs on Google Cloud Run instead, because Render's free plan takes about a minute to wake up. See "Put it on the internet" in the README. This section stays as background.

### Overall picture

```
                    git push
   Your laptop ─────────────────► GitHub repo
                                     │  auto-deploy on push to main
                                     ▼
                              Render (free web service)
                              FastAPI app
                               │         │            │
             session pooler ◄──┘         │            └──► mfapi.in
                     │            private bucket            (only if a CSV is
                     ▼                   ▼                    missing in the bucket)
        Supabase PROD Postgres   Supabase Storage
        (tables)                 bucket "nav-csv"
                                 ({scheme_code}.csv)

   GitHub Actions (daily schedule) ──► POST /admin/refresh-navs on Render
   (refreshes NAVs, wakes Render, keeps Supabase from pausing)
```

| Piece | Job | Free-tier notes |
|---|---|---|
| **Render** web service | Runs FastAPI | About 750 hours/month. Sleeps after about 15 min idle, and the first request then takes about a minute. The disk is wiped on every restart, sleep or redeploy. |
| **Supabase Postgres** (prod project) | All tables | 500 MB |
| **Supabase Storage** bucket | NAV CSVs that survive Render's disk wipes | About 1 GB of file storage on free (check the pricing page) |
| **GitHub Actions** | Daily NAV refresh trigger | Free minutes. Scheduled workflows are turned off after **60 days without repo activity** in public repos. |

### Step 1: Prepare the repo

- [ ] Restructure into `backend/` (Section 2) and fix the Section 9 issues.
- [ ] `requirements.txt` has pinned versions and `python-dotenv` (not `dotenv`).
- [ ] Add a `.python-version` file in `backend/` with your Python version (`3.12`, since your local `.pyc` files are 3.12). Render reads it. Without it, Render picks its own default.
- [ ] Add a `GET /health` endpoint that returns 200. Render uses it to check that the app is up.
- [ ] `.env.example` lists every variable from the table in Step 4.
- [ ] `.env`, `data/`, `.venv/` and `__pycache__/` are git-ignored.
- [ ] Push to GitHub. The repo can be private.

### Step 2: Supabase prod project

1. Create the **prod** project. **Region:** Render's closest region to India is **Singapore**, so create the prod Supabase project in **Singapore** too. Keeping the app and the database in the same region matters more than the distance to the user, because every API call makes several DB queries.
2. Copy the **Session pooler** connection string (Section 7, Step 2). It goes into Render as `DATABASE_URL`.
3. **Storage → New bucket** → name it `nav-csv` → keep it **private** (not public).
4. **Project Settings → API**: copy the **Project URL** and the **service_role** key. The backend uses them to read and write the bucket. The service_role key bypasses all security, so it goes only into Render's environment variables, never into code, git or a frontend.
5. Enable RLS on all tables, or turn off the Data API (Section 7, Step 6).

> To talk to the bucket from Python, you can use the official `supabase` Python package (its storage client) or plain HTTP calls to Supabase's Storage API. Either works. Pick one when you get there.

### Step 3: How NAV CSVs work in production

When the backend needs a fund's NAVs, it checks these in order:

1. **Render's local disk** (`data/nav/{scheme_code}.csv`). Fastest, but disappears whenever Render restarts or sleeps.
2. **The Supabase bucket** (`nav-csv/{scheme_code}.csv`). Download it and save a local copy.
3. **mfapi.in.** Download the full history, convert it (Section 6.1), **upload it to the bucket**, then save a local copy.

The **daily refresh** (`POST /admin/refresh-navs`):

- For every fund in `holdings`, gets the latest NAV from mfapi, adds it to the CSV, uploads the CSV to the bucket, and updates `mutual_funds.latest_nav`.
- Is protected by a secret: the request must send a header matching the `ADMIN_TOKEN` environment variable. Without it, anyone could trigger it.
- Should return quickly (`202 Accepted`) and do the work in the background, so the GitHub Actions call doesn't time out once you have many funds.

### Step 4: Create the Render web service

Render dashboard → **New → Web Service** → connect your GitHub repo.

| Setting | Value |
|---|---|
| Name | `portfolio-analyser-api` (this becomes part of the URL) |
| Region | **Singapore** (same as Supabase prod) |
| Branch | `main` |
| Root Directory | `backend` |
| Runtime | Python |
| Build Command | `pip install -r requirements.txt` |
| Start Command | `alembic upgrade head && uvicorn app.main:app --host 0.0.0.0 --port $PORT` |
| Instance Type | **Free** |
| Health Check Path | `/health` |
| Auto-Deploy | On (deploys on every push to `main`) |

**Why the start command runs migrations:** every deploy brings the prod database up to date before the app starts. Render also has a separate "pre-deploy command" setting, but it may need a paid plan, so the start command is the free way to do it. If a migration fails, the app doesn't start, which is what you want.

**Environment variables** (Render → your service → **Environment**):

| Key | Value |
|---|---|
| `DATABASE_URL` | Supabase **prod** session pooler URI, with `?sslmode=require` |
| `SUPABASE_URL` | Prod Project URL |
| `SUPABASE_SERVICE_ROLE_KEY` | Prod service_role key |
| `NAV_BUCKET` | `nav-csv` |
| `ADMIN_TOKEN` | A long random string you generate |
| `JWT_SECRET` | (later, for auth) another long random string |

### Step 5: Daily refresh with GitHub Actions

1. In GitHub → repo → **Settings → Secrets and variables → Actions**, add:
   - `API_BASE_URL`: your Render URL (for example, `https://portfolio-analyser-api.onrender.com`)
   - `ADMIN_TOKEN`: the same value as on Render
2. Add a workflow file at `.github/workflows/daily-nav-refresh.yml` (at the **repo root**, not inside `backend/`) that:
   - runs on a `schedule` **and** `workflow_dispatch` (so you can also trigger it by hand)
   - calls `POST $API_BASE_URL/admin/refresh-navs` with the `ADMIN_TOKEN` header
   - uses a long timeout and a couple of retries, because Render may need about a minute to wake up
3. **Timing:** fund houses publish NAVs by about 11 PM IST, and mfapi updates after that. Schedule the job for about **2:00 AM IST**. GitHub schedules are in **UTC**, so that's `30 20 * * *` (20:30 UTC). GitHub can start scheduled jobs late, sometimes by many minutes, which is fine here.
4. Push a commit at least every couple of months, or GitHub may turn off the schedule. GitHub emails you before it does.

### Step 6: Deploy and verify

1. Push to `main` → Render builds → the start command runs migrations → the app starts.
2. Open `https://<your-app>.onrender.com/health` → should return 200.
3. Open `https://<your-app>.onrender.com/docs` → Swagger UI works against prod.
4. Supabase prod → **Table Editor**: tables exist, and `alembic_version` shows the latest migration.
5. Run the workflow by hand (**Actions → Daily NAV refresh → Run workflow**) → check that CSVs appear in the `nav-csv` bucket and `latest_nav` has updated.
6. Add one test transaction in prod → check that its NAV and units are correct, then delete it.

### Day-to-day workflow after the first deploy

```
change code / models
   → alembic revision --autogenerate + review the file   (if the schema changed)
   → alembic upgrade head on DEV, test locally
   → commit + push to main
   → Render redeploys and upgrades PROD automatically
   → check /health and Render logs
```

### Free-tier limits to remember

| Limit | Effect | Workaround |
|---|---|---|
| Render sleeps after ~15 min idle | First request after that takes about a minute | Fine for personal use. The daily job wakes it once a day. |
| Render disk is wiped on restart/sleep | Local CSV copies disappear | Bucket and mfapi fallback (Step 3) |
| Supabase pauses after 1 week of no activity | API returns DB errors | The daily job counts as activity. If it does pause, click **Restore**. |
| No Supabase automatic backups | Data loss risk | `pg_dump` the prod DB now and then (Section 8) |
| GitHub stops schedules after 60 days with no activity | Daily refresh stops silently | Push something now and then, and watch for GitHub's warning email |
| Free terms change | Something might start costing money | Re-check the Render and Supabase pricing pages every few months |

When the frontend comes later, you'll also need to allow its URL in FastAPI's CORS settings, and the frontend gets deployed separately (for example, on Vercel or Netlify).

---

## Sources

- [Supabase pricing](https://supabase.com/pricing)
- [Supabase: Connect to your database](https://supabase.com/docs/guides/database/connecting-to-postgres)
- [Supabase: Using SQLAlchemy with Supabase](https://supabase.com/docs/guides/troubleshooting/using-sqlalchemy-with-supabase-FUqebT)
- [Supabase: Supavisor FAQ](https://supabase.com/docs/guides/troubleshooting/supavisor-faq-YyP5tI)
- [Render: FastAPI hosting](https://render.com/hosting/fastapi)
- [Alembic: what autogenerate detects](https://alembic.sqlalchemy.org/en/latest/autogenerate.html#what-does-autogenerate-detect-and-what-does-it-not-detect)
- [GitHub Actions: scheduled workflows](https://docs.github.com/en/actions/writing-workflows/choosing-when-your-workflow-runs/events-that-trigger-workflows#schedule)
- [mfapi.in](https://www.mfapi.in/)
