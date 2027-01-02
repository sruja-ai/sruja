#!/usr/bin/env bash
# Makes the Google Cloud resources the share service needs, and nothing else. Run it once from a machine that is
# signed in to gcloud, as a person who may change IAM on the project. It is safe to run again: every step is skipped
# when the thing it makes is already there.
#
#   PROJECT_ID=my-project REGION=us-central1 ./server/infra/setup.sh
#
# Before this, a person must have made the project and turned on billing. After this, a person must put the Turnstile
# secret key into Secret Manager and set the GitHub repository variables named at the end.

set -euo pipefail

: "${PROJECT_ID:?Set PROJECT_ID to the Google Cloud project id.}"
: "${REGION:?Set REGION to the one region for Cloud Run, the bucket and Firestore.}"

BUCKET="${BUCKET:-sruja-shares-${PROJECT_ID}}"
SERVICE="${SERVICE:-sruja-share}"
ACCOUNT="${ACCOUNT:-sruja-share}"
REPO="${REPO:-sruja-share}"
TURNSTILE_SECRET="${TURNSTILE_SECRET:-turnstile-secret-key}"
LIMIT_SECRET="${LIMIT_SECRET:-limiter-hash-key}"
DAYS="${SHARE_DAYS:-365}"
# When set, a Turnstile proof must name this host; empty accepts any host the site key is used on.
TURNSTILE_HOSTNAME="${TURNSTILE_HOSTNAME:-}"
ORIGINS="${ALLOWED_ORIGINS:-https://app.sruja.ai,https://sruja-ai.github.io}"
# OAuth client id of Firebase's Google provider (not Drive). Empty turns POST /me/session off.
GOOGLE_CLIENT_ID="${GOOGLE_CLIENT_ID:-}"
# One day of slack beyond the year the service already enforces, so the bucket and the service agree.
LIFECYCLE_DAYS=366

# Only enable these on a subsequent deployment after the prerequisites in server/README.md are met.
REVIEW_WRITES="${REVIEW_WRITES:-false}"
NOTICE_WRITES="${NOTICE_WRITES:-false}"
DEPENDANTS="${DEPENDANTS:-false}"
GITHUB_SIGN_IN="${GITHUB_SIGN_IN:-false}"
# The client ID of the GitHub OAuth app. It is not a secret.
GITHUB_CLIENT_ID="${GITHUB_CLIENT_ID:-}"
for feature in REVIEW_WRITES NOTICE_WRITES DEPENDANTS GITHUB_SIGN_IN; do
  case "${!feature}" in
    true|false) ;;
    *) echo "$feature must be true or false." >&2; exit 1 ;;
  esac
done
SA="${ACCOUNT}@${PROJECT_ID}.iam.gserviceaccount.com"
DEPLOYER="${DEPLOYER:-sruja-share-deployer}"
DEPLOY_SA="${DEPLOYER}@${PROJECT_ID}.iam.gserviceaccount.com"
SERVER_DIR="$(cd "$(dirname "$0")/.." && pwd)"

say() { printf '\n== %s\n' "$*"; }

say "Project ${PROJECT_ID}, region ${REGION}"

# Firebase is needed at the end for the deny-all rules. Check now so the rest of the setup is not left half done.
if ! command -v firebase >/dev/null 2>&1; then
  echo "The firebase CLI is not installed. Install it (npm i -g firebase-tools) and run 'firebase login', then re-run this script."
  echo "Nothing has been changed yet."
  exit 1
fi

say "Turning on the APIs the service needs"
gcloud services enable \
  run.googleapis.com \
  storage.googleapis.com \
  firestore.googleapis.com \
  secretmanager.googleapis.com \
  artifactregistry.googleapis.com \
  iamcredentials.googleapis.com \
  iam.googleapis.com \
  cloudresourcemanager.googleapis.com \
  identitytoolkit.googleapis.com \
  --project="${PROJECT_ID}"

say "Bucket ${BUCKET} (private, deleted after a year)"
if gcloud storage buckets describe "gs://${BUCKET}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  echo "already there"
else
  gcloud storage buckets create "gs://${BUCKET}" \
    --project="${PROJECT_ID}" \
    --location="${REGION}" \
    --uniform-bucket-level-access \
    --public-access-prevention \
    --default-storage-class=STANDARD
fi
lifecycle="$(mktemp)"
cat >"${lifecycle}" <<JSON
{
  "rule": [
    {
      "action": { "type": "Delete" },
      "condition": { "daysSinceCustomTime": ${LIFECYCLE_DAYS} }
    }
  ]
}
JSON
gcloud storage buckets update "gs://${BUCKET}" --project="${PROJECT_ID}" --lifecycle-file="${lifecycle}"
rm -f "${lifecycle}"

say "Firestore in Native mode, with a TTL on uploadCounts.expireAt, shares.expiresAt, restrictedLinks.expiresAt, versions.expiresAt, watchers.expiresAt, hooks.expiresAt, threads.expiresAt, reviews.expiresAt, teamsBindings.expiresAt, teamsBindPending.expiresAt, waiting.expiresAt and cancelledPublishes.expiresAt, and indexes on watchers.uid, reviews.waitingFor and shares.dependsOn + shares.expiresAt"
if gcloud firestore databases describe --database='(default)' --project="${PROJECT_ID}" >/dev/null 2>&1; then
  echo "already there"
else
  gcloud firestore databases create --database='(default)' --location="${REGION}" --type=firestore-native --project="${PROJECT_ID}"
fi
# Team links cannot be made again by the service. Without these, a deletion by mistake is final after an hour.
gcloud firestore databases update --database='(default)' --delete-protection --project="${PROJECT_ID}" --quiet
if [ -z "$(gcloud firestore backups schedules list --database='(default)' --project="${PROJECT_ID}" --format='value(name)')" ]; then
  # The privacy page promises seven days. Change both together.
  gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=7d --project="${PROJECT_ID}"
fi
# Counts of shares per minute go away on their own two minutes after they are made.
gcloud firestore fields ttls update expireAt \
  --collection-group=uploadCounts \
  --enable-ttl \
  --project="${PROJECT_ID}" \
  --async || true
# Team and owned links go away when their year (or chosen life) is up. The field is `expiresAt` on `shares` — not
# the rate limiter's `expireAt`. A TTL that names a field nobody writes never deletes anything.
gcloud firestore fields ttls update expiresAt \
  --collection-group=shares \
  --enable-ttl \
  --project="${PROJECT_ID}" \
  --async || true
# Restricted PNGs and their grants expire together. Keep the random id reserved.
gcloud firestore fields ttls update expiresAt \
  --collection-group=restrictedLinks \
  --enable-ttl \
  --project="${PROJECT_ID}" \
  --async || printf 'Warning: Verify restrictedLinks.expiresAt TTL before enabling restricted links.\n' >&2
# Every kept version of a team link carries the expiry of its link — a version stops when its link stops — so the
# history goes away with it. The versions live under the link's document, hence the collection group.
gcloud firestore fields ttls update expiresAt \
  --collection-group=versions \
  --enable-ttl \
  --project="${PROJECT_ID}" \
  --async || true
# A watcher doc and a channel doc carry their link's expiry, and a publish moves them to the link's new expiry in the
# same transaction. Both live under the link's document, hence the collection group; the endpoints refuse on the link's
# own expiry while the TTL lags.
gcloud firestore fields ttls update expiresAt \
  --collection-group=watchers \
  --enable-ttl \
  --project="${PROJECT_ID}" \
  --async || true
gcloud firestore fields ttls update expiresAt \
  --collection-group=hooks \
  --enable-ttl \
  --project="${PROJECT_ID}" \
  --async || true
# A live renewal moves each thread to the new expiry.
gcloud firestore fields ttls update expiresAt \
  --collection-group=threads \
  --enable-ttl \
  --project="${PROJECT_ID}" \
  --async || true
# A live renewal moves each review of a version the same way, so past decisions live as long as their link.
gcloud firestore fields ttls update expiresAt \
  --collection-group=reviews \
  --enable-ttl \
  --project="${PROJECT_ID}" \
  --async || true
# Bindings follow a live link. Pending self-bind challenges expire independently after ten minutes.
for group in teamsBindings teamsBindPending; do
  gcloud firestore fields ttls update expiresAt \
    --collection-group="${group}" \
    --enable-ttl --project="${PROJECT_ID}" --async || \
    printf 'Warning: Verify the TTL on %s.expiresAt before enabling Teams notifications.\n' "${group}" >&2
done
# Each discussion that waits for a person goes 90 days after its last message. They live under notices/<account>, hence the
# collection group. The list is asked for by this field too, with the index Firestore makes by itself: do not exempt it.
gcloud firestore fields ttls update expiresAt \
  --collection-group=waiting \
  --enable-ttl \
  --project="${PROJECT_ID}" \
  --async || true
# A publish that was given up before it arrived is remembered for a day.
gcloud firestore fields ttls update expiresAt \
  --collection-group=cancelledPublishes \
  --enable-ttl \
  --project="${PROJECT_ID}" \
  --async || true
# The watching list asks across every link's watchers at once — a collection-group query, which Firestore answers
# only with a single-field index made at collection-group scope: the automatic ones cover one collection at a time.
# `gcloud firestore indexes fields update` cannot set the scope of an index, so this asks the API it calls. The
# request replaces every index of the field, so it also lists the three that Firestore makes for one collection at a time.
# Asking again for the same ones changes nothing.
index_across_links() {
  local group="$1" field="$2" config="$3" indexes="" index
  for index in 'COLLECTION "order":"ASCENDING"' 'COLLECTION "order":"DESCENDING"' 'COLLECTION "arrayConfig":"CONTAINS"' "COLLECTION_GROUP ${config}"; do
    indexes+="${indexes:+,}{\"queryScope\":\"${index%% *}\",\"fields\":[{\"fieldPath\":\"${field}\",${index#* }}]}"
  done
  curl --fail-with-body --silent --show-error --output /dev/null --request PATCH \
    --header "Authorization: Bearer $(gcloud auth print-access-token)" \
    --header "x-goog-user-project: ${PROJECT_ID}" \
    --header 'Content-Type: application/json' \
    --data "{\"indexConfig\":{\"indexes\":[${indexes}]}}" \
    "${FIRESTORE_API:-https://firestore.googleapis.com}/v1/projects/${PROJECT_ID}/databases/(default)/collectionGroups/${group}/fields/${field}?updateMask=indexConfig" \
    || echo "The index on ${group}.${field} was not made. What needs it answers with an error until it is there." >&2
}
# Without it, `GET /me/watching` says nothing.
index_across_links watchers uid '"order":"ASCENDING"'
# What waits for a reviewer is asked across every link the same way. Without this, `GET /reviews` answers 503.
index_across_links reviews waitingFor '"arrayConfig":"CONTAINS"'
# The dependants list asks for live listed links that point at one system: an array-contains bound on `dependsOn`
# together with a range bound on `expiresAt`. Firestore needs a composite index for that pair. Re-running leaves the
# index that is already there alone.
index_state=$(gcloud firestore indexes composite list --project="${PROJECT_ID}" --format=json 2>/dev/null \
  | python3 -c 'import json,re,sys
wanted=[("dependsOn","CONTAINS"),("expiresAt","ASCENDING")]
def matches(index):
    collection = re.search(r"/collectionGroups/([^/]+)/indexes/", index.get("name", ""))
    fields = [(f.get("fieldPath"), f.get("arrayConfig") or f.get("order")) for f in index.get("fields", []) if not str(f.get("fieldPath", "")).startswith("__")]
    return index.get("queryScope") == "COLLECTION" and collection is not None and collection.group(1) == "shares" and fields == wanted
print(next((str(index.get("state", "READY")).upper() for index in json.load(sys.stdin) if matches(index)), ""))' 2>/dev/null || true)
if [ "${index_state}" = "READY" ]; then
  echo "composite index on shares (dependsOn CONTAINS, expiresAt ASC) already there"
elif [ "${index_state}" = "CREATING" ]; then
  echo "composite index on shares (dependsOn CONTAINS, expiresAt ASC) is CREATING; wait until it is READY before enabling dependants"
elif [ -n "${index_state}" ]; then
  echo "composite index on shares (dependsOn CONTAINS, expiresAt ASC) is in state ${index_state}; repair or delete it, then run this script again" >&2
else
  gcloud firestore indexes composite create \
    --project="${PROJECT_ID}" \
    --collection-group=shares \
    --query-scope=COLLECTION \
    --field-config=field-path=dependsOn,array-config=contains \
    --field-config=field-path=expiresAt,order=ascending \
    --async || echo "The composite index on shares (dependsOn, expiresAt) was not made. Dependants answers with an error until it is there." >&2
fi

# The team diagram is one JSON string and must not be indexed field-by-field (Firestore allows at most 40,000 index
# entries per document).
gcloud firestore indexes fields update diagramJson \
  --collection-group=shares \
  --disable-indexes \
  --project="${PROJECT_ID}" \
  --async || true

# Showcase public copies and card PNGs must not be indexed (#1495).
for spec in payload:text payload:svg card:png; do
  group="${spec%%:*}"
  field="${spec#*:}"
  gcloud firestore indexes fields update "${field}" \
    --collection-group="${group}" \
    --disable-indexes \
    --project="${PROJECT_ID}" \
    --async || true
done

# Open showcase reports are read newest-first with a bounded limit: composite index on (status ASC, createdAt DESC).
reports_index_state=$(gcloud firestore indexes composite list --project="${PROJECT_ID}" --format=json 2>/dev/null \
  | python3 -c 'import json,re,sys
wanted=[("status","ASCENDING"),("createdAt","DESCENDING")]
def matches(index):
    collection = re.search(r"/collectionGroups/([^/]+)/indexes/", index.get("name", ""))
    fields = [(f.get("fieldPath"), f.get("arrayConfig") or f.get("order")) for f in index.get("fields", []) if not str(f.get("fieldPath", "")).startswith("__")]
    return index.get("queryScope") == "COLLECTION" and collection is not None and collection.group(1) == "showcaseReports" and fields == wanted
print(next((str(index.get("state", "READY")).upper() for index in json.load(sys.stdin) if matches(index)), ""))' 2>/dev/null || true)
if [ "${reports_index_state}" = "READY" ]; then
  echo "composite index on showcaseReports (status ASC, createdAt DESC) already there"
elif [ "${reports_index_state}" = "CREATING" ]; then
  echo "composite index on showcaseReports (status ASC, createdAt DESC) is CREATING; wait until it is READY before enabling SHOWCASE"
elif [ -n "${reports_index_state}" ]; then
  echo "composite index on showcaseReports (status ASC, createdAt DESC) is in state ${reports_index_state}; repair or delete it, then run this script again" >&2
else
  gcloud firestore indexes composite create \
    --project="${PROJECT_ID}" \
    --collection-group=showcaseReports \
    --query-scope=COLLECTION \
    --field-config=field-path=status,order=ascending \
    --field-config=field-path=createdAt,order=descending \
    --async || echo "The composite index on showcaseReports (status, createdAt) was not made. Open reports answer with an error until it is there." >&2
fi

say "Service account ${ACCOUNT}"
if gcloud iam service-accounts describe "${SA}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  echo "already there"
else
  gcloud iam service-accounts create "${ACCOUNT}" \
    --display-name="Share service" \
    --project="${PROJECT_ID}"
fi

say "Firebase session access for the runtime account"
PROJECT_ID="$PROJECT_ID" ACCOUNT="$ACCOUNT" DEPLOYER="$DEPLOYER" "$SERVER_DIR/infra/session-iam.sh"

say "Storage, Firestore and secret access for the runtime account"
gcloud storage buckets add-iam-policy-binding "gs://${BUCKET}" \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${SA}" \
  --role="roles/storage.objectAdmin"
gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${SA}" \
  --role="roles/datastore.user"

say "The Turnstile secret and the limiter hash key (add the Turnstile key yourself; nothing secret is written by this script)"
if gcloud secrets describe "${TURNSTILE_SECRET}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  echo "already there"
else
  gcloud secrets create "${TURNSTILE_SECRET}" --project="${PROJECT_ID}"
fi
gcloud secrets add-iam-policy-binding "${TURNSTILE_SECRET}" \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${SA}" \
  --role="roles/secretmanager.secretAccessor"

# A key for the HMAC that names rate-limit documents. Make one here if there is none; it is never printed.
if gcloud secrets describe "${LIMIT_SECRET}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  echo "limiter hash key already there"
else
  gcloud secrets create "${LIMIT_SECRET}" --project="${PROJECT_ID}"
  python3 -c 'import secrets; print(secrets.token_urlsafe(32), end="")' | \
    gcloud secrets versions add "${LIMIT_SECRET}" --data-file=- --project="${PROJECT_ID}"
fi
gcloud secrets add-iam-policy-binding "${LIMIT_SECRET}" \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${SA}" \
  --role="roles/secretmanager.secretAccessor"

say "Artifact Registry repository ${REPO}"
if gcloud artifacts repositories describe "${REPO}" --location="${REGION}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  echo "already there"
else
  gcloud artifacts repositories create "${REPO}" \
    --repository-format=docker \
    --location="${REGION}" \
    --description="Share service image" \
    --project="${PROJECT_ID}"
fi

say "A separate deployer account for GitHub Actions (the public service must not be able to redeploy itself)"
if gcloud iam service-accounts describe "${DEPLOY_SA}" --project="${PROJECT_ID}" >/dev/null 2>&1; then
  echo "already there"
else
  gcloud iam service-accounts create "${DEPLOYER}" \
    --display-name="Share service deployer" \
    --project="${PROJECT_ID}"
fi
gcloud artifacts repositories add-iam-policy-binding "${REPO}" \
  --location="${REGION}" \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${DEPLOY_SA}" \
  --role="roles/artifactregistry.writer"
gcloud projects add-iam-policy-binding "${PROJECT_ID}" \
  --member="serviceAccount:${DEPLOY_SA}" \
  --role="roles/run.admin"
# Only on the runtime account: enough to deploy as it, not to use every account in the project.
gcloud iam service-accounts add-iam-policy-binding "${SA}" \
  --project="${PROJECT_ID}" \
  --member="serviceAccount:${DEPLOY_SA}" \
  --role="roles/iam.serviceAccountUser"

say "Cloud Run service ${SERVICE} (serverless: scales to zero, capped at five instances)"
# ^;^ makes ; the separator between settings, so the commas inside ALLOWED_ORIGINS stay in the value.
gcloud run deploy "${SERVICE}" \
  --project="${PROJECT_ID}" \
  --region="${REGION}" \
  --image="${REGION}-docker.pkg.dev/${PROJECT_ID}/${REPO}/${SERVICE}:latest" \
  --service-account="${SA}" \
  --allow-unauthenticated \
  --min-instances=0 \
  --max-instances=5 \
  --memory=256Mi \
  --concurrency=80 \
  --set-env-vars="^;^BUCKET=${BUCKET};ALLOWED_ORIGINS=${ORIGINS};SHARE_DAYS=${DAYS};TURNSTILE_SITE_KEY=${TURNSTILE_SITE_KEY:-};TURNSTILE_HOSTNAME=${TURNSTILE_HOSTNAME};GOOGLE_CLIENT_ID=${GOOGLE_CLIENT_ID};REVIEW_WRITES=${REVIEW_WRITES};NOTICE_WRITES=${NOTICE_WRITES};DEPENDANTS=${DEPENDANTS};GITHUB_SIGN_IN=${GITHUB_SIGN_IN};GITHUB_CLIENT_ID=${GITHUB_CLIENT_ID}" \
  --set-secrets="TURNSTILE_SECRET_KEY=${TURNSTILE_SECRET}:latest,LIMIT_HASH_KEY=${LIMIT_SECRET}:latest" \
  --quiet || {
    echo "The first deploy can wait until the image is pushed by the GitHub workflow."
    echo "Re-run just this last step, or let .github/workflows/deploy-share.yml do it."
  }

# Last: deny-all rules. Everything above is already in place if this step is the one that fails.
say "Firestore rules: deny every client (only Cloud Run writes)"
# firebase.json sits beside firestore.rules. The CLI must be run from `server/` or it will not find that file.
if (cd "${SERVER_DIR}" && firebase deploy --only firestore:rules --project="${PROJECT_ID}" --non-interactive); then
  echo "Deny-all rules are live. Check them again under Firestore → Rules."
else
  echo "firebase deploy did not run. Apply server/firestore.rules by hand (deny all), then check it:"
  echo "  https://console.firebase.google.com/project/${PROJECT_ID}/firestore/rules"
  exit 1
fi

cat <<NEXT

What is left for a person:

1. Put the Turnstile secret key into Secret Manager:
   echo -n 'the-key' | gcloud secrets versions add ${TURNSTILE_SECRET} --data-file=- --project=${PROJECT_ID}

2. In the GitHub repository, under Settings → Secrets and variables → Actions → Variables, set:
   GCP_PROJECT_ID=${PROJECT_ID}
   GCP_REGION=${REGION}
   GCP_SERVICE=${SERVICE}
   GCP_ARTIFACT_REPO=${REPO}
   SHARE_SERVICE_URL=https://${SERVICE}-xxxxx-uc.a.run.app   # after the first deploy prints the address
   TURNSTILE_SITE_KEY=0x…   # the site key of the widget for app.sruja.ai
   TURNSTILE_HOSTNAME=app.sruja.ai   # optional; same value passed to setup.sh, the page hosting the widget
   GOOGLE_CLIENT_ID=….apps.googleusercontent.com   # Firebase Google provider, not Drive
   ALLOWED_ORIGINS=https://app.sruja.ai\,https://sruja-ai.github.io   # \, : the deploy step splits values on commas

3. In the GitHub repository, under Settings → Secrets and variables → Actions → Secrets, set:
   GCP_WORKLOAD_IDENTITY_PROVIDER=projects/…/locations/global/workloadIdentityPools/…/providers/…
   GCP_DEPLOY_SERVICE_ACCOUNT=${DEPLOY_SA}
   GCP_RUNTIME_SERVICE_ACCOUNT=${SA}
   (Those come from Workload Identity Federation for this repository. docs/sharing-deploy.md has the commands. Bind the pool to the *deployer* account.)

4. Optional: map a custom domain to the Cloud Run service. Otherwise use the run.app address.

NEXT
