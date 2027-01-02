#!/usr/bin/env bash
# Whether the image for Render starts and answers, with the memory of Render's free plan. GitHub runs it for every change.
#   docker build -t kosh-render -f deploy/render/Dockerfile . && DATABASE_URL=... bash deploy/render/check.sh
set -euo pipefail
here=http://127.0.0.1:10000

# As on Render, /tmp is empty at the start, whatever the image has there
docker run -d --name kosh-render --network host --memory 512m --memory-swap 512m \
  --tmpfs /tmp:mode=1777 \
  -e RENDER_EXTERNAL_URL=https://kosh.example.com -e ENVIRONMENT=prod -e DB_CONNECTIONS=6 -e ENABLE_SCHEDULER=false \
  -e JWT_SECRET=only-for-this-test-run-and-nowhere-else-0123456789 \
  -e ADMIN_TOKEN=only-for-this-test-run-and-nowhere-else-9876543210 -e DATABASE_URL kosh-render
trap 'docker logs kosh-render; docker rm -f kosh-render >/dev/null' EXIT

curl --fail --silent --output /dev/null --retry 60 --retry-connrefused --retry-delay 1 $here/api/health
curl --fail --silent $here/api/ready | grep -q '"database":"ok"'
curl --fail --silent --head -H 'X-Forwarded-Proto: https' $here/login > /tmp/kosh-headers
grep -qi '^content-security-policy:' /tmp/kosh-headers
grep -qi '^strict-transport-security:' /tmp/kosh-headers

# A request without a login is refused in words, and its numbers are written down
[ "$(curl --silent --output /dev/null --write-out '%{http_code}' $here/api/accounts)" = 401 ]
curl --fail --silent -H 'X-Admin-Token: only-for-this-test-run-and-nowhere-else-9876543210' $here/api/metrics | grep -q kosh_request_seconds

# Wrong passwords are counted for the address that Cloudflare names, whatever else the visitor claims
try() {
  curl --silent --output /dev/null --write-out '%{http_code}' -H "CF-Connecting-IP: $1" -H "X-Forwarded-For: 192.0.2.$2" \
    -d 'username=nobody@example.com&password=wrong' $here/api/auth/login
}
for turn in 1 2 3 4 5; do [ "$(try 198.51.100.1 "$turn")" = 401 ]; done
[ "$(try 198.51.100.1 6)" = 429 ]
[ "$(try 198.51.100.2 7)" = 401 ]

docker restart -t 30 kosh-render >/dev/null # the tables are there now, which is the short way to start
curl --fail --silent --output /dev/null --retry 60 --retry-connrefused --retry-delay 1 $here/api/ready
[ "$(docker logs kosh-render 2>&1 | grep -c 'Running upgrade  ->')" = 1 ]
echo "Kosh starts as it does on Render"
