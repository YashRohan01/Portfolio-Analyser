#!/usr/bin/env bash
# Starts the API and the website in one container. When either of them ends, so does the container, and the host starts it again.
set -euo pipefail

# Render gives every service an address. With a domain of your own, set FRONTEND_URL=https://your.domain there.
export FRONTEND_URL=${FRONTEND_URL:-${RENDER_EXTERNAL_URL:-}}
if [ -z "$FRONTEND_URL" ]; then
  echo "Set FRONTEND_URL to the address of Kosh, such as https://kosh.example.com" >&2
  exit 1
fi
FRONTEND_URL=${FRONTEND_URL%/}
export CORS_ORIGINS=${CORS_ORIGINS:-[\"$FRONTEND_URL\"]}
export GOOGLE_REDIRECT_URI=${GOOGLE_REDIRECT_URI:-$FRONTEND_URL/api/auth/google/callback}

# Every request comes through the host's own servers. Render's are behind Cloudflare, which writes the visitor's address into
# CF-Connecting-IP. Unlike X-Forwarded-For, a visitor can't put something else there.
export PORT=${PORT:-10000} BACKEND_URL=http://127.0.0.1:8000
export TRUSTED_PROXY=${TRUSTED_PROXY:-0.0.0.0/0} VISITOR_HEADER=${VISITOR_HEADER:-CF-Connecting-IP}
# shellcheck disable=SC2016 # only these names are filled in, the others belong to nginx
envsubst '${PORT} ${BACKEND_URL} ${TRUSTED_PROXY} ${VISITOR_HEADER}' \
  < /etc/nginx/kosh/default.conf.template > /tmp/kosh-site.conf

# Upgrades only add to the database, they never remove data
if ! python /etc/kosh/up_to_date.py; then
  python -m app.db.check
  alembic upgrade head
fi

# For /metrics. Render starts the container with an empty /tmp, so what the image has there is gone
export PROMETHEUS_MULTIPROC_DIR=${PROMETHEUS_MULTIPROC_DIR:-/tmp/kosh-metrics}
mkdir -p "$PROMETHEUS_MULTIPROC_DIR"
find "$PROMETHEUS_MULTIPROC_DIR" -maxdepth 1 -name '*.db' -delete # numbers of processes that are gone

uvicorn app.main:app --host 127.0.0.1 --port 8000 --timeout-graceful-shutdown 20 --no-access-log &
backend=$!
# The website only opens once the API answers, so the host sends nobody to half a Kosh
until (: < /dev/tcp/127.0.0.1/8000) 2>/dev/null; do
  kill -0 "$backend" # ends this script when the API couldn't start; its own message is above
  sleep 0.5
done
nginx -e stderr -c /etc/kosh/nginx.conf -g "daemon off;" &
website=$!

stop() {
  kill -QUIT "$website" 2>/dev/null || true # both finish what is under way
  kill -TERM "$backend" 2>/dev/null || true
  wait "$website" "$backend" || true
}
trap 'stop; exit 0' TERM INT
status=0
wait -n "$backend" "$website" || status=$?
echo "A part of Kosh ended, so the rest stops too" >&2
stop
exit $((status == 0 ? 1 : status))
