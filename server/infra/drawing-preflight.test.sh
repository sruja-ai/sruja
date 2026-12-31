#!/usr/bin/env bash
# Offline test for drawing-preflight.sh using a mocked gcloud binary.
# Exercises quota bounds, test window state, Secret Manager IAM separation,
# Firestore TTL, alert policies, permission failures and ensures no secret
# payloads or mutations are ever requested or printed.
set -euo pipefail
cd "$(dirname "$0")"
sandbox="$(mktemp -d)"
trap 'rm -rf "$sandbox"' EXIT

export sandbox PROJECT_ID=secret-project-123 REGION=us-central1 SERVICE=sruja-share
export ACCOUNT=runtime-acct DEPLOYER=deployer-acct
export PATH="$sandbox:/usr/bin:/bin"

cat > "$sandbox/gcloud" <<'MOCK'
#!/bin/bash
set -eu
echo "$*" >> "$sandbox/calls"
case "$1 $2 $3" in
  'run services describe')
    [[ ! -f "$sandbox/deny_run" ]] || exit 1
    cat "$sandbox/run.json" ;;
  'secrets get-iam-policy '*)
    [[ ! -f "$sandbox/deny_iam" ]] || exit 1
    cat "$sandbox/iam.json" ;;
  'firestore fields ttls')
    [[ ! -f "$sandbox/deny_ttl" ]] || exit 1
    cat "$sandbox/ttl.json" ;;
  'monitoring policies list')
    [[ ! -f "$sandbox/deny_alerts" ]] || exit 1
    cat "$sandbox/alerts.json" ;;
  *)
    echo "Unexpected gcloud call: $*" >&2
    exit 99 ;;
esac
MOCK
chmod +x "$sandbox/gcloud"

write_run() {
  local sa="$1" max_scale="$2" policy="$3" model="$4" test_start="$5" openai_binding="$6"
  python3 - "$sandbox/run.json" "$sa" "$max_scale" "$policy" "$model" "$test_start" "$openai_binding" <<'PY'
import json, sys
path, sa, max_scale, policy, model, test_start, openai_binding = sys.argv[1:]
env = [
    {'name': 'APP_ORIGIN', 'value': 'https://app.example.org'},
    {'name': 'TURNSTILE_HOSTNAME', 'value': 'app.example.org'},
    {'name': 'TURNSTILE_SECRET_KEY', 'valueFrom': {'secretKeyRef': {'name': 'ts-secret-raw'}}},
    {'name': 'LIMIT_HASH_KEY', 'valueFrom': {'secretKeyRef': {'name': 'lh-secret-raw'}}},
]
if policy:
    env.append({'name': 'ASSISTANT_POLICY', 'value': policy})
if model:
    env.append({'name': 'ASSISTANT_DRAWING_MODEL', 'value': model})
if test_start:
    env.append({'name': 'ASSISTANT_DRAWING_TEST_START', 'value': test_start})
if openai_binding == 'secret':
    env.append({'name': 'ASSISTANT_OPENAI_KEY', 'valueFrom': {'secretKeyRef': {'name': 'oa-secret-raw'}}})
elif openai_binding == 'plain':
    env.append({'name': 'ASSISTANT_OPENAI_KEY', 'value': 'sk-must-never-print'})
json.dump({
    'spec': {'template': {
        'metadata': {'annotations': {'autoscaling.knative.dev/maxScale': max_scale}},
        'spec': {'serviceAccountName': sa, 'containers': [{'env': env}]},
    }}
}, open(path, 'w'))
PY
}

cat > "$sandbox/iam.json" <<'JSON'
{"bindings":[{"role":"roles/secretmanager.secretAccessor","members":["serviceAccount:runtime-acct@secret-project-123.iam.gserviceaccount.com"]}]}
JSON
cat > "$sandbox/ttl.json" <<'JSON'
[{"name":"projects/secret-project-123/databases/(default)/collectionGroups/uploadCounts/fields/expireAt","ttlConfig":{"state":"ACTIVE"}}]
JSON
cat > "$sandbox/alerts.json" <<'JSON'
[{"name":"projects/secret-project-123/alertPolicies/1","enabled":true,"conditions":[{"displayName":"drawing upstream errors"}]}]
JSON

# 1. Healthy drawing-only config passes and leaks no identifiers or secret names.
write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' 'model-id-secret-value' '' 'secret'
out="$(./drawing-preflight.sh)"
[[ "$out" == *"PASS assistant_policy:"* ]]
[[ "$out" == *"PASS secret_iam.ASSISTANT_OPENAI_KEY:"* ]]
[[ "$out" == *"PASS monitoring_alerts:"* ]]
[[ "$out" == *"MANUAL provider_spend:"* ]]
! grep -qE 'secret-project-123|runtime-acct|deployer-acct|oa-secret-raw|ts-secret-raw|lh-secret-raw|model-id-secret-value|app\.example\.org' <<< "$out"
! grep -qE 'versions access|update|create|delete|add-iam-policy-binding' "$sandbox/calls"

# 2. Active test window warns without failing and without printing timestamp.
now_ts="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' 'gpt-test' "$now_ts" 'secret'
out="$(./drawing-preflight.sh)"
[[ "$out" == *"WARN test_window: active"* ]]
! grep -q "$now_ts" <<< "$out"

# 3. Failures are caught: quota over cap, plain env key, missing model, deployer secret access, inactive TTL.
expect_fail() {
  local label="$1" pattern="$2"
  local output=""
  if output="$(./drawing-preflight.sh 2>&1)"; then
    echo "Expected failure for: $label" >&2
    exit 1
  fi
  if ! grep -q "$pattern" <<< "$output"; then
    echo "Missing expected pattern '$pattern' for: $label" >&2
    echo "$output" >&2
    exit 1
  fi
  if grep -q 'sk-must-never-print' <<< "$output"; then
    echo "Secret value leaked for: $label" >&2
    exit 1
  fi
}

write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 '{"daily":200,"drawing":{"daily":101,"perAddress":20}}' 'gpt-test' '' 'secret'
expect_fail 'daily over 100' 'FAIL drawing_quota:'

write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' '' '' 'secret'
expect_fail 'missing model' 'FAIL drawing_model:'

write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' 'gpt-test' '' 'plain'
expect_fail 'plain secret env' 'FAIL secret_binding.ASSISTANT_OPENAI_KEY:'

write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' 'gpt-test' '' 'secret'
cat > "$sandbox/iam.json" <<'JSON'
{"bindings":[{"role":"roles/secretmanager.secretAccessor","members":["serviceAccount:runtime-acct@secret-project-123.iam.gserviceaccount.com","serviceAccount:deployer-acct@secret-project-123.iam.gserviceaccount.com"]}]}
JSON
expect_fail 'deployer has secret access' 'FAIL secret_iam.TURNSTILE_SECRET_KEY:'

cat > "$sandbox/iam.json" <<'JSON'
{"bindings":[{"role":"roles/secretmanager.secretAccessor","members":["serviceAccount:runtime-acct@secret-project-123.iam.gserviceaccount.com"]}]}
JSON
cat > "$sandbox/ttl.json" <<'JSON'
[{"name":"projects/secret-project-123/databases/(default)/collectionGroups/uploadCounts/fields/expireAt","ttlConfig":{"state":"CREATING"}}]
JSON
expect_fail 'ttl not active' 'FAIL firestore_ttl:'

cat > "$sandbox/ttl.json" <<'JSON'
[{"name":"projects/secret-project-123/databases/(default)/collectionGroups/uploadCounts/fields/expireAt","ttlConfig":{"state":"ACTIVE"}}]
JSON
DEPLOYER="$ACCOUNT" expect_fail 'same principal' 'FAIL principals:'

touch "$sandbox/deny_run"
expect_fail 'cloud run denied' 'FAIL cloud_run:'
rm "$sandbox/deny_run"

# 4. Missing monitoring alert policy warns (does not fail).
echo '[]' > "$sandbox/alerts.json"
out="$(./drawing-preflight.sh)"
[[ "$out" == *"WARN monitoring_alerts:"* ]]

echo "Drawing preflight checks passed"
