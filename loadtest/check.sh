#!/usr/bin/env bash
# A minute of the load test with 20 people, as GitHub runs it. Needs Redis on port 6379 and an empty Postgres database called
# kosh_load_ci in DATABASE_URL. It fails when 1% of the requests fail, or when 5% take longer than a second.
set -euo pipefail
cd "$(dirname "$0")/../backend"

# Nothing here may reach a server of somebody else
export MFAPI_BASE_URL=http://127.0.0.1:9 YAHOO_BASE_URL=http://127.0.0.1:9 AMFI_NAV_URL=http://127.0.0.1:9 AMFI_HISTORY_URL=http://127.0.0.1:9
export FUND_DATA_URL=http://127.0.0.1:9 FUND_FACTS_URL=http://127.0.0.1:9 EXPENSE_RATIO_URL=http://127.0.0.1:9
export JWT_SECRET=only-for-the-load-test-and-long-enough ADMIN_TOKEN=only-for-the-load-test
export ENV_FILE=/dev/null ENABLE_SCHEDULER=false REDIS_URL=redis://localhost:6379/0 WEB_CONCURRENCY=2
PROMETHEUS_MULTIPROC_DIR=$(mktemp -d)
export PROMETHEUS_MULTIPROC_DIR

alembic upgrade head
python ../loadtest/seed.py --users 30

# Without the website in front. Each person comes from an address of their own.
uvicorn app.main:app --port 8000 --no-access-log --forwarded-allow-ips 127.0.0.1 &
server=$!
trap 'kill $server' EXIT
until python -c "import urllib.request; urllib.request.urlopen('http://localhost:8000/ready')" 2>/dev/null; do
  kill -0 $server
  sleep 1
done

KOSH_HOST=http://localhost:8000 KOSH_API="" KOSH_PEOPLE=30 KOSH_USERS=20 KOSH_UP=0.3 KOSH_HOLD=0.6 KOSH_DOWN=0.1 KOSH_MOST_MS=1000 \
  locust -f ../loadtest/locustfile.py --headless --only-summary
