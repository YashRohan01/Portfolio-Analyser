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

**NAV history:** the CSV files in `backend/data/nav_history/` are used when they are there. New NAVs come from
AMFI, or from mfapi.in when AMFI doesn't answer. A fund without a file gets its whole history from mfapi.in the first time it is
needed, because AMFI takes about 40 seconds for that.

**What each fund holds:** the daily job stores the newest monthly list of holdings, first for funds that somebody owns or
has a SIP in, then for 150 other schemes each time it runs, every six hours (`FUND_DATA_PER_RUN`). The data comes from
[Capital Friends](https://capitalfriends.in) under CC BY 4.0, so keep the credit wherever the app shows it.

**Voice:** set one or more of `NVIDIA_API_KEY`, `GROQ_API_KEY` and `GEMINI_API_KEY` in `backend/.env` to show the microphone
buttons. The recording, its words and the names of the user's accounts go to hosted models: Groq's for the speech, NVIDIA's for filling
in the form, each for the other when it doesn't answer, and Google's Gemini when neither does. Balances and other transactions don't. Read
their terms on what they keep before you use a free key for private things: on Gemini's free tier Google may use it to improve its
products. Without a key everything can still be typed. Browsers allow the microphone on `localhost` or over HTTPS only.

**Telling investments:** one recording of up to 90 seconds can tell a whole SIP: the fund, stock or ETF, its first and last date,
what was skipped, moved or bought for another amount, and what was sold. A model only fills in a fixed form of what was said.
`spoken_investments.py` checks it against the words, and `told_dates_service.py` puts it on the dates of the SIP. The user sees the whole
list, the latest first, and nothing is saved before they press the button.

**Ask Kosh:** the chat beside the search takes anything that can be done in Kosh, typed or spoken: "increase all my mutual fund SIPs by 500
rupees". A model only turns the message into a list of asks (`chat_prompt.py`): what to do, with what, and the numbers that were said.
`chat_parts.py` finds which payments, transactions or accounts are meant and works out what each becomes, without AI. The user sees
the old and the new and confirms. What wasn't mentioned stays as it is: "this SIP to 2.5k a month" changes only the amount, and "shift it to
the second Monday of every month" only the day. "This SIP" is the one whose page is open, also in "all my SIPs plus 500 except this one". The model gets the message, up to three messages
before it and the names of the accounts, never amounts from Kosh or what the user holds. It needs the same keys as voice, and both count towards `VOICE_PER_DAY`.

**One microphone for everything:** every microphone button, also the widget's, opens the same chat, so a SIP can be changed from the page of an
account. Transactions that are told together ("I paid these from my Kotak credit card: 450 to Swiggy, 200 to Uber") take one request and
are checked one by one, "Transaction 1 of 2". `POST /entries/several` saves all of them or none. `named_accounts` in `voice_checks.py` finds the
account by its name, bank and kind: "Kotak credit card" is never the savings account at Kotak, nor another bank's card.

**Changing a payment:** every change to a SIP, recurring payment, EMI or recurring deposit shows the same card first, in the chat and in the
forms: what was paid until now, and what will be from now on (`PaymentTerms.tsx`). `payment_change_service.py` saves several of them
together, all or none.

**When a model doesn't answer:** a failed request is tried again after 0.5 and then 1 second, within 10 seconds in all. Then
the next company gets it. The model that failed is left alone for 30 seconds, then 1 minute, 2, 4 and so on up to 15, until it answers
again, so nobody waits for it each time. `voice_models.py` holds these numbers.

**Recurring payments:** rent, subscriptions and other bills are taken from an account on their days, on their own or into a PPF account,
another investment or a loan. The daily job records each one once. SIPs and recurring deposits are listed with them but take their
own money, so choosing one there only sets the account that pays it.

**Goals:** a goal has an amount in today's money, a date and what counts for it: shares of funds, stocks and deposits, or rupees in an
account. SIPs count in the same share. Kosh works out what all of it becomes by the date, with the returns the user expects, and compares it with
the target after price rises. It names the monthly amount or the later date that closes a gap, never what to buy. The usual returns and
their ranges are at the top of `goal_progress_service.py`, and from where a goal is on track in `calculations/goals.py`.

**Families:** under Family portfolio somebody starts a family and invites others by their full username or email. They get an email
with a link and join only when they accept, logged in with the account that was invited. From then on everybody in the family sees each
other's holdings, added up. Accounts, spending, statements and loans are never shared. Under Privacy each member chooses for every
investment and every transaction whether it is shown, hidden with its amount still counted as "Private investments", or left out with its
amount. A choice is for everybody, or for one person, for whom it then counts instead. So two people can see different totals. Only the
member sees their choices, and the family view leaves the items out on the server. A person is in one family at a time, a family has
up to ten people, and an invite ends after 7 days.

**Email:** nothing is sent until `EMAILS_ON=true`. Also set `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` and `EMAIL_FROM` in `backend/.env`. Gmail with an app password
is free (about 500 emails a day), and Brevo or Amazon SES need only other values. While emails are off, new accounts need no confirmation on your own computer, and the link of each invite is written to the backend's log. The link starts with
`FRONTEND_URL`, so with `localhost` it opens only on the computer that runs Kosh.

Every email comes from this one address, never from the user who caused it, so make a mailbox for Kosh. With Gmail, `EMAIL_FROM` has to be
that same Gmail address or one of its confirmed aliases.

**Accounts and cards:** only a name is needed. Statements are the truth: on the last
day of each saved statement, the account has the balance that the statement prints, whatever its transactions add up to
(`steps` in `balance_service.py`). So statements can be imported in any order and months can be missing. Without a statement,
all transactions add up, from the starting amount if there is one. The banks in the drop-down
are in `calculations/banks.py` and `lib/banks.ts`.

**Bank and card statements:** press "Import statements" and give any number of PDF, Excel or CSV files, with their passwords if they have
one. Kosh suggests the account of each by the number and the bank printed on it (`statement_owner.py`, `statement_matcher.py`), and the user
confirms or corrects the list. An account that is missing is added. A card statement also gives the total due, limit and bill dates. The
file is read on the server by fixed rules, and nothing in it goes to an AI model or anywhere else. Neither the file nor its password is
kept. The columns are found by their headings, so most banks work without a setting of their own. To support a new way of writing a
payee, add an example to `test_statements.py` and adjust `narrations.py`. A line is a duplicate when the account already has a
transaction with the same date and amount, whatever its time or name. The user is asked how many of them to keep.
Statements of one account may overlap: what another saved statement has too is counted once, without asking.

**One transaction every 5 seconds** for each user, typed or spoken (lines of a statement don't count), and 50 spoken ones a day (`VOICE_PER_DAY`). All users
together stay under `NVIDIA_REQUESTS_PER_MINUTE`, `GROQ_REQUESTS_PER_MINUTE` and `GEMINI_REQUESTS_PER_MINUTE`.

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

**Editing and deleting from a list:** every row ends in a three-dot menu, `RowActions`. A new list of things that are held takes it from
`useHoldingActions`, SIPs from `useSipActions` and lines of an account from `useStatementActions`. Deleting a fund or stock takes its purchases, sales
and SIPs along (`holding_removal_service.py`), after the user saw how many there are.

**Finding transactions:** the tabs of the transactions page share one set of filters, `Narrowed` in `narrowing.py`. Every word typed has to
be in the row's names, note, category or account, and a number can also be its amount. Nothing is guessed. A new list of transactions takes
the same filters through `narrowing_service.py` and adds its number to `transaction_count_service.py`. The transaction history on a fund's page
uses them too, without the search.

**Limits:** 5 wrong passwords in 15 minutes for an account from one address, 300 requests a minute for a user and 60 for an
address without a login (`REQUESTS_PER_MINUTE`, `GUEST_REQUESTS_PER_MINUTE`), 120 changes a minute (`WRITES_PER_MINUTE`) and 100 bank
statements an hour. nginx stops an address that asks more than 30 times a second before that. All server processes count
together in Redis. A refusal is a 429 that says how long to wait, and every answer says how many requests are left.

**Keeping it safe:** what to hold on to when something is added.

- A row is only found through its public id and its owner (`public_id_service.py`), and every endpoint outside the short list in
  `tests/test_access.py` needs a login.
- Files from users are read in a process of their own (`statement_process.py`) with 80 seconds, 768 MB and none of the server's settings. A
  request can have 1 MB, and only the paths in `LARGEST_FILES` (`protection.py`) take files.
- A new password ends all logins at once. What works with the login cookie only answers Kosh's own pages (`from_own_pages` in `routers/auth.py`).
- `frontend/nginx/headers.conf` says which scripts, pictures and connections a page may use. A new site for pictures has to be added there. A host
  without this nginx, such as Vercel, has to send the same headers.
- The public roles of Supabase have no rights on the tables. A migration never gives them any.
- The server doesn't start online with a short or known `JWT_SECRET` or `ADMIN_TOKEN`.

**The menu:** a few sections (`NAV` in `frontend/src/App.tsx`). A section opens its first entry and has the others in a drop-down, and pages that
belong closely together are tabs of one entry. A new page goes into one of these, not into the menu itself.

**Speed:** a kept answer costs one trip to the database instead of up to forty.

- **Answers are kept** for five minutes in Redis (`kept_answers.py`), under the version of the user's data. Triggers in the database raise that
  version in the same transaction as any change, so an old answer is never shown, whoever made the change. New prices drop all of them.
  `X-Cache: HIT` marks a kept answer.
- **What a request has read** is shared with the user's other requests until the version changes (`kept_reads.py`), so a page
  that asks nine things works out the portfolio once.
- **Pages are loaded ahead** (`frontend/src/lib/ahead.ts`): those in the menu once the open page is done, and any other when the mouse stops on its
  link. Each page is a file of its own.
- **Without Redis** everything goes on, but then there can only be one process.

Three rules keep it right. A new table with rows of a user needs `SELECT count_changes('its_name')` in its migration, as in
`a3b5c7d9e1f2_data_versions.py`. A new GET that depends on more than the user's own rows and the prices gets `@always_fresh`. And a page of the menu that
asks for something new needs it in `ahead.ts` too.

**Watching it:** `/health` says that the process runs, `/ready` that it reaches the database, and `/metrics` has numbers for Prometheus: how long each kind
of request took, its trips to the database and how many answers were found ready. It needs the header `X-Admin-Token`. Every request is a line in the
log, as JSON once `ENVIRONMENT=prod`, with an id that the answer has as `X-Request-ID`. One that took over a second is a warning.
The Timing tab of a browser shows where the time went.

**Load test:** [loadtest/README.md](loadtest/README.md).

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
# export VITE_API_BASE_URL=https://YOUR_KOSH_ADDRESS/api for the Kosh on the internet
# export KOSH_FIXED_SERVER=true as well for the Play Store, whose version only ever talks to that server
npm run app
cd android
./gradlew assembleDebug testDebugUnitTest
```

The app is then `app/build/outputs/apk/debug/app-debug.apk`, called "Kosh Test" on the phone. Run `npm run app` again
after each change to the website. `test-on-phone.sh` runs the tests that need a phone or an emulator.

**Updates of the app:** every merge into main puts a new `kosh.apk` on the
[Releases page](https://github.com/YashRohan01/Portfolio-Analyser/releases/latest). Phones that have it look there and install
it themselves, on Android 12 and newer without asking, while nobody uses Kosh. This needs a key that only you have, because
phones take a new version only from whoever signed the first one:

1. Run the command at the top of `deploy/signing-key.sh` once and add the two secrets that it names to the repository. Keep a
   copy of the key and its password: without them the app on your phone can't be updated any more, only installed again.
2. After the next merge into main, open the Releases page on the phone and install `kosh.apk`.
3. The first time there is a newer version, press "Update" and allow Kosh to install apps.

"Kosh Test" is signed with a key that is in this repository, so it is for trying things out and never updates itself.

**Try the app with Kosh on your own computer:** the phone and the computer have to be in the same Wi-Fi, at home.

1. Start Kosh so that other devices can open it. In PowerShell, in the project's folder:
   `$env:KOSH_OPEN_ON="0.0.0.0"; docker compose up --build`
2. Run `ipconfig` and look for "IPv4 Address" of your Wi-Fi, such as `192.168.1.5`.
3. Install the app on the phone, press "Change" on its login page and type that address.

If it doesn't connect, open `http://192.168.1.5:5173` in the phone's browser. If that fails too, Windows is blocking it: allow
Docker in "Allow an app through Windows Firewall" for private networks. Everything travels without encryption inside your Wi-Fi.
Without the first line, only your own computer can open Kosh.

**Voice against the real models:** the tests use saved answers and cost nothing. `python -m scripts.try_voice` in `backend`
sends 80 sentences to NVIDIA and lists the fields that came back wrong. `--company groq` or
`--company gemini` asks another one, `--investments` tries SIPs, purchases and sales, and `--chat` tries messages to the chat.

## How the code is split

| Folder | What is in it |
| --- | --- |
| `backend/app/calculations` | The maths: cost, returns, SIP dates, splits, interest. No database or network. |
| `backend/app/clients` | One file per outside source: mfapi.in, AMFI, Capital Friends, Yahoo Finance, Google and its Gemini, NVIDIA, Groq. |
| `backend/app/services` | One file per kind of investment. Each reports its holdings in the same shape. |
| `backend/app/services/portfolio_service.py` | The only file that merges them into one portfolio. |
| `backend/app/services/family_service.py` | Who is in a family, and leaving it. Every view of a family starts here. |
| `backend/app/services/family_invite_service.py` | Finding somebody, sending an invite and its answer. |
| `backend/app/services/family_portfolio_service.py` | The holdings of a family as one portfolio. |
| `backend/app/services/family_privacy_service.py` | What each member hides from it, and `calculations/parting.py` divides a holding by that. |
| `backend/app/services/email_service.py` | Writes the emails. `clients/smtp_client.py` sends them. |
| `backend/app/services/insight_service.py` | Diversification, overlap, risk and the health score. |
| `backend/app/services/diversity_service.py` | The diversity calculator: its score, report and the limits behind them (`LIMITS`). |
| `backend/app/services/investment_types.py` | The list of deposits, bonds, metals and other types. The form is drawn from it. |
| `backend/app/services/balance_service.py` | Balances: every payment in or out of an account, whichever service it comes from. |
| `backend/app/services/recurring_service.py` | Payments that repeat: recording those that are due, and the list with SIPs, deposits and EMIs. |
| `backend/app/services/goal_sources.py` | What can count for a goal, with its value and what goes in each month. |
| `backend/app/services/goal_progress_service.py` | The only file that merges those into how far a goal is. |
| `backend/app/services/wealth_service.py` | The only file that adds up accounts, investments and loans. |
| `backend/app/services/voice_models.py` | Which company's model answers: the tries, the waits and the fallback. |
| `backend/app/services/voice_workflow.py` | The fixed steps from a recording to a filled-in form, in LangGraph. |
| `backend/app/services/chat_service.py` | The chat: from a message to what the user checks. `chat_parts.py` builds each part of the answer. |
| `backend/app/services/payment_change_service.py` | The old and new terms of SIPs, recurring payments and EMIs, and saving several at once. |
| `backend/app/calculations/statement_table.py` | Finds the columns of a statement and turns its lines into dated amounts. |
| `backend/app/calculations/narrations.py` | Finds who was paid in the text a bank prints. |
| `backend/app/calculations/statement_owner.py` | Finds the bank and account number that a statement is for. |
| `backend/app/calculations/card_summary.py` | Finds the total due, limit and dates of a card statement. |
| `backend/app/services/statement_matcher.py` | Suggests which account a statement belongs to. |
| `backend/app/services/statement_reader.py` | Opens PDF, Excel and CSV files, locked ones too. |
| `backend/app/services/statement_process.py` | Runs that in a process of its own, with limits on time and memory. |
| `backend/app/services/statement_sorter.py` | Suggests a category for each line, and finds what is in the app already. |
| `backend/app/services/statement_service.py` | The review of a statement, saving it and undoing it. |
| `backend/app/services/activity_recorder.py` | Tells the database who is acting, so their changes are written down. |
| `backend/app/services/activity_places.py` | Finds the page that an action in the history leads to. |
| `backend/app/services/activity_undo.py` | Takes recorded changes back, and finds what builds on them. |
| `backend/app/services/activity_words.py` | Says in words what each action was. |
| `backend/app/services/public_id_service.py` | Turns public ids into row numbers, only for rows the user owns. |
| `backend/app/services/username_service.py` | Which usernames are allowed and free. |
| `backend/app/services/rate_limiter.py` | All limits on tries and requests. |
| `backend/app/services/kept_answers.py`, `kept_reads.py` | What is kept so that it needn't be worked out again. |
| `backend/app/core/shared.py` | Redis, and going on without it. |
| `backend/app/core/watching.py` | The log of requests and the numbers at `/metrics`. |
| `backend/app/core/protection.py` | What every request passes first: the limits and the private headers. |
| `backend/app/calculations/official_rates.py` | PPF, EPF and small savings rates. Add a line when a new rate is announced. |
| `backend/app/services/analysis_service.py` | Looks through the funds: what the money is really in, and which funds hold a stock. |
| `backend/app/services/widget_service.py` | The figures for the phone's home screen, in one answer. |
| `frontend/src` | The React app: `api`, `components`, `pages`. |
| `frontend/src/app` | What is different in the phone app: `phone.ts` is the only door to Android. |
| `frontend/android/app/src/main/java/app/kosh/wealth` | The Android side: the login, Google, saving files and the widgets. |

## Logos

Logos are linked to, never stored here. Banks, their fund houses and some companies work as they are. For all others, get a
free client ID from https://developers.brandfetch.com and add it to `backend/.env` as `BRANDFETCH_CLIENT_ID`. It starts with
a 1 and is not the longer API key. Then run `docker compose up -d`, because a restart doesn't read the file again. The backend's log
says when the ID is missing or looks wrong. Without a logo, the initials are shown.

Fund houses are listed in `frontend/src/lib/logos.ts`. For a new one, add its website there and its name to `logos.test.ts`.
If Brandfetch has no logo for it, add the `https://` address of a square picture on its own website before that.

## Put it on the internet

Kosh runs on [Render](https://render.com), on its free plan, in Singapore, which is the closest it has to the Supabase database in
Seoul. `render.yaml` describes it: one server with the website and the API at one https address.

1. Open https://dashboard.render.com/blueprint/new, sign in with GitHub and choose this repository.
2. Render asks for the values that only you have. Copy them from `backend/.env`, and leave empty what you don't use.
   `DATABASE_URL` is the Session pooler address. If your Google client is a file in `backend/credentials/`, take `client_id` and
   `client_secret` from it. The two other secrets are made by Render.
3. Press "Deploy Blueprint". After some minutes the page of the service `kosh` shows its address, such as `https://kosh.onrender.com`.
4. On GitHub, under Settings > Secrets and variables > Actions > Variables, add that address as `KOSH_ADDRESS`. New versions of the
   Android app then know it, and the daily NAV refresh wakes Kosh up.
5. For Google login, add `YOUR_ADDRESS/api/auth/google/callback` to the redirect addresses of your client at
   https://console.cloud.google.com/auth/clients. As long as the app is in "Testing" at
   https://console.cloud.google.com/auth/audience, only the test users listed there can use it.

Every merge into main goes online by itself once all tests have passed. **The database is the same one your own computer uses**, so
after a merge that changes tables, also run `git pull` and `docker compose up --build` there. An older version doesn't start on newer tables.

**What free means:** Kosh sleeps after 15 minutes without a visitor, and the next one waits about a minute. Recurring payments and SIP purchases
are made when it wakes up. Long statements take long to read, because the server has a tenth of a processor.
While emails are off, new people can only join with Google. When you switch them on, use port 2525 of a service such as
Brevo, because Render's free plan blocks the usual ports 465 and 587.

**When there are more users:** set `plan` in `render.yaml` to `0.5c-512mb`, which never sleeps, or a larger one. Several processes
(`WEB_CONCURRENCY`) or servers (`numInstances`) need a Key Value store from Render, with its address as `REDIS_URL`, and
`DB_CONNECTIONS` counts for each server, within what Supabase allows.

`deploy/cloud-run.sh` puts Kosh on Google Cloud Run instead. It isn't used.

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
