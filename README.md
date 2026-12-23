# Kosh

Kosh is Hindi for treasury. It keeps all of a person's money in one place: bank accounts, cards, cash and spending, and mutual funds, NSE and BSE
stocks, SIPs in any of them, deposits, provident funds, bonds, gold and other assets, compared with the same money in an index. Expenses can be
typed, spoken or read from a bank statement. All figures come from fixed calculations. AI only turns a spoken sentence into a filled-in form.

## Start it

You need Docker, and `backend/.env`. Copy `backend/.env.example` and fill it in the first time.

```
docker compose up --build
```

- App: http://localhost:5173
- API documentation: http://localhost:8000/docs

When the backend starts, it adds any missing tables and columns to the database in `DATABASE_URL`. Upgrades never
remove data.

**Supabase:** use the Session pooler address (Connect > Session pooler) as `DATABASE_URL`. The direct address,
`db.PROJECT_REF.supabase.co`, usually works over IPv6 only, which Docker containers rarely have.

**If the backend is unhealthy:** `docker compose logs backend --tail 30` says why.

**Google login:** put the client file from Google Cloud Console in `backend/credentials/`, or set `GOOGLE_CLIENT_ID`
and `GOOGLE_CLIENT_SECRET`. The client's redirect address must be `http://localhost:8000/auth/google/callback`.

**NAV history:** the CSV files in `backend/data/nav_history/` are used when they are there. Other funds are fetched
from mfapi.in the first time they are needed.

**What each fund holds:** the daily job stores the newest monthly list of holdings, first for funds that somebody owns or
has a SIP in, then for 150 other schemes each time it runs, every six hours (`FUND_DATA_PER_RUN`). The data comes from
[Capital Friends](https://capitalfriends.in) under CC BY 4.0, so keep the credit wherever the app shows it.

**Voice:** set `NVIDIA_API_KEY`, `GROQ_API_KEY` or both in `backend/.env` to show the microphone buttons. The recording, its
words and the names of the user's accounts go to hosted models: Groq's for the speech, NVIDIA's for filling in the form, and
the other one when the first doesn't answer. Balances and other transactions don't. Read the terms of both on what they keep before you use a free key for private things. Without a
key everything can still be typed. Browsers allow the microphone on `localhost` or over HTTPS only.

**When a model doesn't answer:** a failed request is tried again after 0.5 and then 1 second, within 10 seconds in all. Then
the other company gets it. The model that failed is left alone for 30 seconds, then 1 minute, 2, 4 and so on up to 15, until it answers
again, so nobody waits for it each time. `voice_models.py` holds these numbers.

**Recurring payments:** rent, subscriptions and other bills are taken from an account on their days, on their own or into a PPF account,
another investment or a loan. The daily job records each one once. SIPs and recurring deposits are listed with them but take their
own money, so choosing one there only sets the account that pays it.

**Families:** under Family portfolio somebody starts a family and invites others by their full username or email. They get an email
with a link and join only when they accept, logged in with the account that was invited. From then on everybody in the family sees each
other's holdings, added up. Accounts, spending, statements and loans are never shared. A person is in one family at a time, a family has
up to ten people, and an invite ends after 7 days.

**Email:** nothing is sent until `EMAILS_ON=true`. Also set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `EMAIL_FROM` in `backend/.env`. Gmail with an app password
is free (about 500 emails a day), and Brevo or Amazon SES need only other values. While emails are off, new accounts need no confirmation on your own computer, and the link of each invite is written to the backend's log. The link starts with
`FRONTEND_URL`, so with `localhost` it opens only on the computer that runs Kosh.

Every email comes from this one address, never from the user who caused it, so make a mailbox for Kosh. With Gmail, `EMAIL_FROM` has to be
that same Gmail address or one of its confirmed aliases.

**Bank and card statements:** press "Import statement" and give a PDF, Excel or CSV file, with its password if it has one. The
file is read on the server by fixed rules, and nothing in it goes to an AI model or anywhere else. Neither the file nor its password is
kept. The columns are found by their headings, so most banks work without a setting of their own. To support a new way of writing a
payee, add an example to `test_statements.py` and adjust `narrations.py`.

**One transaction every 5 seconds** for each user, typed or spoken (lines of a statement don't count), and 50 spoken ones a day (`VOICE_PER_DAY`). All users
together stay under `NVIDIA_REQUESTS_PER_MINUTE` and `GROQ_REQUESTS_PER_MINUTE`.

**Usernames and addresses:** everybody picks a username at their first login, and their pages are under it, such as
`/asha/spending`. It is only for reading: what is shown always belongs to whoever is signed in. A Bloom filter answers most
checks for a free username without the database, and the database's unique rule has the last word. A new page needs its first word in
`frontend/src/auth/addresses.ts` and in `RESERVED` in `username_service.py`; the tests say so when one is missing.

**Ids:** rows have a number inside and a random `public_id` outside. Only `public_id` appears in addresses and answers.
Use the types in `backend/app/schemas/ids.py` for a new field; sending a number out by mistake is an error.

**Activity and undo:** every change a user makes is listed under Activity, and several can be undone together. Database triggers
write down each row before and after, so it works for every endpoint of a router with `PublicIdRoute` without extra code. Undoing
replays the changes backwards, takes along later actions that build on them, and refuses what would leave a sale without its units.
The history starts with the upgrade that added it. For a new table with rows of a user:

1. In its migration: `op.execute("SELECT track_activity('the_table')")`.
2. In `activity_words.py`: its words, and whether it belongs to `INVESTMENTS` or `MONEY`. A test fails until both are done.
3. A job that changes rows on its own does it inside `activity_recorder.by_app(db, user_id, "name.of_the_job")`.

**Limits:** 5 wrong passwords in 15 minutes for an account from one address, 300 requests a minute for a user and 60 for an
address without a login (`REQUESTS_PER_MINUTE`, `GUEST_REQUESTS_PER_MINUTE`). They are counted in memory, so each server
process counts for itself.

## Work on it

```
cd backend
pip install -r requirements-dev.txt
alembic upgrade head
uvicorn app.main:app --reload --port 8000

cd frontend
npm install
npm run dev
```

**Tests:** `pytest` in `backend` and `npm test` in `frontend`. The backend tests need an empty Postgres database whose
name ends in `_test`, given as `TEST_DATABASE_URL`. They refuse to run on any other, because they clear every table.

**Screen sizes:** `npm run test:sizes` in `frontend` opens every page in a real browser at 17 sizes, from a small phone to a
wide monitor, with answers saved in `e2e/replies.json`, so no backend is needed. Run `npx playwright install` once before.
A page that asks the API for something new needs that answer added to the file.

**The Android app:** the same website, packed with [Capacitor](https://capacitorjs.com), with widgets in Kotlin. You need
Node 24, Java 21 and the Android SDK (Android Studio brings the last two).

```
cd frontend
# export VITE_API_BASE_URL=https://YOUR_KOSH_ADDRESS/api once Kosh is on the internet
npm run app
cd android
./gradlew assembleDebug testDebugUnitTest
```

The app is then `app/build/outputs/apk/debug/app-debug.apk`, called "Kosh Test" on the phone. Run `npm run app` again
after each change to the website. `test-on-phone.sh` runs the tests that need a phone or an emulator.

**Try the app with Kosh on your own computer:** the phone and the computer have to be in the same Wi-Fi, at home.

1. Start Kosh so that other devices can open it. In PowerShell, in the project's folder:
   `$env:KOSH_OPEN_ON="0.0.0.0"; docker compose up --build`
2. Run `ipconfig` and look for "IPv4 Address" of your Wi-Fi, such as `192.168.1.5`.
3. Install Kosh Test on the phone, press "Change" on its login page and type that address.

If it doesn't connect, open `http://192.168.1.5:5173` in the phone's browser. If that fails too, Windows is blocking it: allow
Docker in "Allow an app through Windows Firewall" for private networks. Everything travels without encryption inside your Wi-Fi.
Without the first line, only your own computer can open Kosh.

**Voice against the real models:** the tests use saved answers and cost nothing. `python -m scripts.try_voice` in `backend`
sends 80 sentences to NVIDIA and lists the fields that came back wrong. `--company groq` asks Groq instead.

## How the code is split

| Folder | What is in it |
| --- | --- |
| `backend/app/calculations` | The maths: cost, returns, SIP dates, splits, interest. No database or network. |
| `backend/app/clients` | One file per outside source: mfapi.in, AMFI, Capital Friends, Yahoo Finance, Google, NVIDIA, Groq. |
| `backend/app/services` | One file per kind of investment. Each reports its holdings in the same shape. |
| `backend/app/services/portfolio_service.py` | The only file that merges them into one portfolio. |
| `backend/app/services/family_service.py` | Who is in a family, and leaving it. Every view of a family starts here. |
| `backend/app/services/family_invite_service.py` | Finding somebody, sending an invite and its answer. |
| `backend/app/services/family_portfolio_service.py` | The holdings of a family as one portfolio. |
| `backend/app/services/email_service.py` | Writes the emails. `clients/smtp_client.py` sends them. |
| `backend/app/services/insight_service.py` | Diversification, overlap, risk and the health score. |
| `backend/app/services/investment_types.py` | The list of deposits, bonds, metals and other types. The form is drawn from it. |
| `backend/app/services/balance_service.py` | Balances: every payment in or out of an account, whichever service it comes from. |
| `backend/app/services/recurring_service.py` | Payments that repeat: recording those that are due, and the list with SIPs, deposits and EMIs. |
| `backend/app/services/wealth_service.py` | The only file that adds up accounts, investments and loans. |
| `backend/app/services/voice_models.py` | Which company's model answers: the tries, the waits and the fallback. |
| `backend/app/services/voice_workflow.py` | The fixed steps from a recording to a filled-in form, in LangGraph. |
| `backend/app/calculations/statement_table.py` | Finds the columns of a statement and turns its lines into dated amounts. |
| `backend/app/calculations/narrations.py` | Finds who was paid in the text a bank prints. |
| `backend/app/services/statement_reader.py` | Opens PDF, Excel and CSV files, locked ones too. |
| `backend/app/services/statement_sorter.py` | Suggests a category for each line, and finds what is in the app already. |
| `backend/app/services/statement_service.py` | The review of a statement, saving it and undoing it. |
| `backend/app/services/activity_recorder.py` | Tells the database who is acting, so their changes are written down. |
| `backend/app/services/activity_undo.py` | Takes recorded changes back, and finds what builds on them. |
| `backend/app/services/activity_words.py` | Says in words what each action was. |
| `backend/app/services/public_id_service.py` | Turns public ids into row numbers, only for rows the user owns. |
| `backend/app/services/username_service.py` | Which usernames are allowed and free. |
| `backend/app/services/rate_limiter.py` | All limits on tries and requests. |
| `backend/app/core/protection.py` | What every request passes first: the limits and the private headers. |
| `backend/app/calculations/official_rates.py` | PPF, EPF and small savings rates. Add a line when a new rate is announced. |
| `backend/app/services/analysis_service.py` | Looks through the funds: what the money is really in, and which funds hold a stock. |
| `backend/app/services/widget_service.py` | The figures for the phone's home screen, in one answer. |
| `frontend/src` | The React app: `api`, `components`, `pages`. |
| `frontend/src/app` | What is different in the phone app: `phone.ts` is the only door to Android. |
| `frontend/android/app/src/main/java/app/kosh/wealth` | The Android side: the login, Google, saving files and the widgets. |

## Logos

Logos are linked to, never stored here. Banks, their fund houses and some companies work as they are. For all others, get a
free client ID from https://developers.brandfetch.com and add it to `backend/.env` as `BRANDFETCH_CLIENT_ID`. Without a logo,
the initials are shown.

## Put it on the internet

This is on hold until the app is finished. It will then probably be Render, or Vercel for the website; the steps below are for
Google Cloud.

Kosh runs on Google Cloud Run, in Seoul beside the Supabase database. It sleeps when nobody uses it and never runs more
than one server. You need a Google Cloud account with a bank card.

1. Make a project at https://console.cloud.google.com/projectcreate and link your billing account to it.
2. Copy `backend/.env` to a file called `kosh.env`. Fill in the email settings (see "Email" above): every new
   account has to confirm its address, and without them new people can only join with Google. Everybody can make an account; to
   keep Kosh to a few people, list their addresses in `SIGN_UP_EMAILS=`, with commas between them.
   `JWT_SECRET` and `ADMIN_TOKEN` need at least 32 characters. If your Google client is a file in
   `backend/credentials/`, copy its `client_id` and `client_secret` to `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
3. Open https://shell.cloud.google.com, choose Upload in its menu and pick `kosh.env`. Then run, with your project's ID:

```
gcloud config set project YOUR_PROJECT_ID
git clone https://github.com/YashRohan01/Portfolio-Analyser.git
bash Portfolio-Analyser/deploy/cloud-run.sh ~/kosh.env
```

It says what it does and ends with the address of Kosh. Delete `kosh.env` from Cloud Shell afterwards. To put a newer
version online, run `git pull` in that folder and the script again, without the file. To change a setting, upload a new
`kosh.env` and name it again.

**Google login for everybody:** as long as the app is in "Testing" at https://console.cloud.google.com/auth/audience, only the test users
listed there can use it. Press "Publish app" to open it.

The script sets up a warning by email at 200 rupees a month, but Google doesn't stop anything at that amount. The daily
job runs on its own schedule there. **The database is the same one your own computer uses**, so after the tables are updated, also run
`git pull` and `docker compose up --build` on your computer. An older version doesn't start on newer tables.

## The daily NAV refresh

The GitHub workflow "Daily NAV Refresh" saves the newest NAV of every fund. GitHub starts its own schedules 3 to 6 hours late,
so a timer in the Supabase database starts the workflow at 12:30 am IST. GitHub's schedule stays as a second run.

1. On GitHub, make a fine-grained personal access token for this repository only, with the permission Actions: Read and write.
2. In Supabase, open Integrations > Vault and add it as a secret called `github_nav_refresh_token`.
3. Run `deploy/nav-refresh.sql` in Supabase's SQL Editor. The end of the file says how to try it at once.

When the token expires or is deleted, the 12:30 run stops and only the late one is left. Put the new token in the same secret.

## Publish the images

Every push to `main` runs the tests, then builds both images and pushes them to Docker Hub. This needs two secrets under
Settings > Secrets and variables > Actions: `DOCKERHUB_USERNAME` and `DOCKERHUB_TOKEN`.

To push from your own computer, add `DOCKERHUB_USERNAME=your-name` to a file called `.env` next to `docker-compose.yml`, then:

```
docker login
docker compose build
docker compose push
```
