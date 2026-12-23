#!/usr/bin/env bash
# Puts Kosh on Google Cloud Run, or updates it. Made for Cloud Shell: https://shell.cloud.google.com
#
#   bash deploy/cloud-run.sh kosh.env    the first time, and whenever a setting changes
#   bash deploy/cloud-run.sh             to put a newer version online
#
# kosh.env is a copy of backend/.env. It is kept in Google's Secret Manager, so it can be deleted afterwards.
set -euo pipefail

REGION=${REGION:-asia-northeast3} # Seoul, beside the Supabase database
SETTINGS_FILE=${1:-}
SECRET=kosh-settings
DAILY="30 1,7,17 * * *" # India time: new NAVs at night, early risers, and share prices after the market closes

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
stop() {
  printf '\n%s\n' "$*" >&2
  exit 1
}
setting() { sed -n "s/^[[:space:]]*$1[[:space:]]*=[[:space:]]*//p" "$SETTINGS_FILE" | tail -n 1 | tr -d "\r\"'"; }

# Builds a folder into an image. In a new project Google needs some minutes until Cloud Build may work there,
# and refuses it until then. Only that is worth another try: an error in the code would stay.
build() {
  local wait log
  log=$(mktemp)
  for wait in 30 60 90 120 0; do
    if gcloud builds submit "$1" --tag "$2" --quiet 2>&1 | tee "$log"; then
      rm "$log"
      return
    fi
    grep -qiE "PERMISSION_DENIED|does not have [^ ]* ?(permission|access)" "$log" || stop "The $1 could not be built. The lines above say why."
    [ "$wait" = 0 ] && break
    echo "Google is still setting up Cloud Build in this project. Trying again in $wait seconds."
    sleep "$wait"
  done
  stop "Google still refuses to build here, after five minutes. Wait a while and run this script again. If that doesn't help, send this:
$(gcloud projects get-iam-policy "$PROJECT" --flatten='bindings[].members' --format='value(bindings.role,bindings.members)' --filter='bindings.members:(build compute)')"
}

cd "$(dirname "$0")/.."
PROJECT=$(gcloud config get-value project 2>/dev/null)
[ -n "$PROJECT" ] && [ "$PROJECT" != "(unset)" ] || stop "Choose a project first: gcloud config set project YOUR_PROJECT_ID"
NUMBER=$(gcloud projects describe "$PROJECT" --format='value(projectNumber)')
BILLING=$(gcloud billing projects describe "$PROJECT" --format='value(billingAccountName)')
[ -n "$BILLING" ] || stop "This project has no billing account yet. Add one at https://console.cloud.google.com/billing/linkedaccount?project=$PROJECT"

# ---------- Settings, checked before anything is made ----------

if [ -n "$SETTINGS_FILE" ]; then
  [ -f "$SETTINGS_FILE" ] || stop "There is no file $SETTINGS_FILE here."
  for name in DATABASE_URL JWT_SECRET ADMIN_TOKEN; do
    [ -n "$(setting $name)" ] || stop "$name is missing in $SETTINGS_FILE."
    case "$(setting $name)" in replace-me* | *PASSWORD@*) stop "$name in $SETTINGS_FILE still has the example value." ;; esac
  done
  for name in JWT_SECRET ADMIN_TOKEN; do
    value=$(setting $name)
    [ ${#value} -ge 32 ] || stop "$name in $SETTINGS_FILE is too short to be safe on the internet. Make one with: openssl rand -base64 48"
  done
  if [ -z "$(setting SMTP_HOST)" ]; then
    [ -n "$(setting GOOGLE_CLIENT_ID)" ] || stop "Nobody new could join: fill in the email settings (SMTP_HOST and the four below it) or the Google login in $SETTINGS_FILE."
    echo "SMTP_HOST is empty, so family invites can't be sent, and new people can only join with Google."
  fi
  [ -n "$(setting SIGN_UP_EMAILS)" ] && echo "Only the addresses in SIGN_UP_EMAILS can make an account." || echo "Everybody can make an account."
fi

say "1 of 6: switching on the services"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com cloudbuild.googleapis.com \
  secretmanager.googleapis.com cloudscheduler.googleapis.com billingbudgets.googleapis.com iam.googleapis.com

say "2 of 6: a warning by email before it costs much"
ACCOUNT=${BILLING#billingAccounts/}
if gcloud billing budgets list --billing-account="$ACCOUNT" --format='value(displayName)' | grep -qx "Kosh"; then
  echo "Already there."
else
  CURRENCY=$(gcloud billing accounts describe "$ACCOUNT" --format='value(currencyCode)')
  AMOUNT=5
  [ "$CURRENCY" = INR ] && AMOUNT=200
  gcloud billing budgets create --billing-account="$ACCOUNT" --display-name="Kosh" \
    --budget-amount="$AMOUNT" --filter-projects="projects/$NUMBER" \
    --threshold-rule=percent=0.25 --threshold-rule=percent=0.5 --threshold-rule=percent=1.0
  echo "Google emails you at a quarter, at half and at all of $AMOUNT ${CURRENCY:-} a month. It warns, but doesn't switch anything off."
fi

# ---------- Two accounts that can do only what they need ----------

SERVER=kosh-server@$PROJECT.iam.gserviceaccount.com
CLOCK=kosh-clock@$PROJECT.iam.gserviceaccount.com
for account in "$SERVER" "$CLOCK"; do
  gcloud iam service-accounts describe "$account" >/dev/null 2>&1 || {
    gcloud iam service-accounts create "${account%%@*}" --display-name="${account%%@*}"
    until gcloud iam service-accounts describe "$account" >/dev/null 2>&1; do sleep 2; done
  }
done

say "3 of 6: keeping the settings in Secret Manager"
if [ -n "$SETTINGS_FILE" ]; then
  gcloud secrets describe $SECRET >/dev/null 2>&1 || gcloud secrets create $SECRET --replication-policy=automatic
  if ! gcloud secrets versions access latest --secret=$SECRET 2>/dev/null | cmp -s - "$SETTINGS_FILE"; then
    gcloud secrets versions add $SECRET --data-file="$SETTINGS_FILE"
  fi
else
  gcloud secrets describe $SECRET >/dev/null 2>&1 || stop "The first time, name the file with the settings: bash deploy/cloud-run.sh kosh.env"
fi
gcloud secrets add-iam-policy-binding $SECRET --member="serviceAccount:$SERVER" \
  --role=roles/secretmanager.secretAccessor --condition=None >/dev/null

say "4 of 6: building both images, which takes some minutes"
IMAGES=$REGION-docker.pkg.dev/$PROJECT/kosh
gcloud artifacts repositories describe kosh --location="$REGION" >/dev/null 2>&1 ||
  gcloud artifacts repositories create kosh --location="$REGION" --repository-format=docker
gcloud artifacts repositories set-cleanup-policies kosh --location="$REGION" --policy=deploy/keep-images.json --no-dry-run >/dev/null
gcloud projects add-iam-policy-binding "$PROJECT" --member="serviceAccount:$NUMBER-compute@developer.gserviceaccount.com" \
  --role=roles/cloudbuild.builds.builder --condition=None >/dev/null
# Cloud Build's own account at Google, without which every build is refused. Does nothing when it is there,
# and when it fails, the builds below still get their tries
gcloud beta services identity create --service=cloudbuild.googleapis.com --quiet >/dev/null || true
VERSION=$(git rev-parse --short HEAD)-$(date +%s)
build backend "$IMAGES/backend:$VERSION"
build frontend "$IMAGES/frontend:$VERSION"

URL=https://kosh-$NUMBER.$REGION.run.app
VALUES="^;^ENVIRONMENT=prod;ENV_FILE=/settings/kosh.env;ENABLE_SCHEDULER=false;FRONTEND_URL=$URL"
VALUES="$VALUES;GOOGLE_REDIRECT_URI=$URL/api/auth/google/callback;CORS_ORIGINS=[\"$URL\",\"https://localhost\"]"
BACKEND=(--image="$IMAGES/backend:$VERSION" --cpu=1 --memory=1Gi --set-env-vars="$VALUES" --set-secrets="/settings/kosh.env=$SECRET:latest")
JOB=(--region="$REGION" --service-account="$SERVER" --max-retries=1 "${BACKEND[@]}")

say "5 of 6: updating the tables. This only ever adds to the database"
gcloud run jobs deploy kosh-tables "${JOB[@]}" --task-timeout=10m \
  --command=sh --args="-c,python -m app.db.check && alembic upgrade head" --execute-now --wait
gcloud run jobs deploy kosh-daily "${JOB[@]}" --task-timeout=30m --command=python --args="-m,app.services.daily_service"

say "6 of 6: putting it online"
# One server at most: that is a limit on the bill, and the limits on wrong passwords are counted in its memory.
# The website passes /api on to the backend beside it, which can't be reached from outside.
gcloud run deploy kosh --region="$REGION" --service-account="$SERVER" --allow-unauthenticated \
  --min-instances=0 --max-instances=1 --timeout=120 --cpu-boost \
  --container=website --image="$IMAGES/frontend:$VERSION" --port=8080 --cpu=0.5 --memory=256Mi \
  --set-env-vars="BACKEND_URL=http://127.0.0.1:8000,TRUSTED_PROXY=0.0.0.0/0" --depends-on=backend \
  --container=backend "${BACKEND[@]}" --command=uvicorn --args="app.main:app,--host,0.0.0.0,--port,8000" \
  --startup-probe="httpGet.path=/health,httpGet.port=8000,periodSeconds=1,timeoutSeconds=1,failureThreshold=60"

gcloud run jobs add-iam-policy-binding kosh-daily --region="$REGION" --member="serviceAccount:$CLOCK" \
  --role=roles/run.invoker >/dev/null
ACTION=create
gcloud scheduler jobs describe kosh-daily --location="$REGION" >/dev/null 2>&1 && ACTION=update
gcloud scheduler jobs $ACTION http kosh-daily --location="$REGION" --schedule="$DAILY" --time-zone=Asia/Kolkata \
  --uri="https://run.googleapis.com/v2/projects/$PROJECT/locations/$REGION/jobs/kosh-daily:run" \
  --http-method=POST --oauth-service-account-email="$CLOCK" >/dev/null

curl --fail --silent --show-error --max-time 90 "$URL/api/health" >/dev/null || stop "Kosh is deployed, but $URL doesn't answer. Look at its log: https://console.cloud.google.com/run/detail/$REGION/kosh/logs?project=$PROJECT"
say "Kosh is online at $URL"
echo "For Google login, add this address to the redirect addresses of your OAuth client at"
echo "https://console.cloud.google.com/auth/clients"
echo "  $URL/api/auth/google/callback"
[ -z "$SETTINGS_FILE" ] || echo "You can delete $SETTINGS_FILE here now. Its values are in Secret Manager."
