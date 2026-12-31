#!/usr/bin/env bash
# Offline test for drawing-preflight.sh using a mocked gcloud binary.
# Exercises quota bounds, valueFrom/secretKeyRef handling, test window state,
# Secret Manager IAM separation (actual runtime SA, conditional vs unconditional
# bindings), Firestore TTL, per-service alert coverage with notification channels,
# exit codes, permission failures and ensures no secret payloads or mutations are
# ever requested or printed.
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
  local traffic_json="${7:-}"
  if [[ -z "$traffic_json" ]]; then
    traffic_json='[{"latestRevision":true,"percent":100}]'
  fi
  local anthropic_binding="${8:-}"
  local latest_created="${9:-rev-2}"
  local latest_ready="${10:-rev-2}"
  python3 - "$sandbox/run.json" "$sa" "$max_scale" "$policy" "$model" "$test_start" "$openai_binding" "$traffic_json" "$anthropic_binding" "$latest_created" "$latest_ready" <<'PY'
import json, sys
path, sa, max_scale, policy, model, test_start, openai_binding, traffic_json, anthropic_binding, latest_created, latest_ready = sys.argv[1:]
env = [
    {'name': 'APP_ORIGIN', 'value': 'https://app.example.org'},
    {'name': 'TURNSTILE_HOSTNAME', 'value': 'app.example.org'},
    {'name': 'TURNSTILE_SECRET_KEY', 'valueFrom': {'secretKeyRef': {'name': 'ts-secret-raw'}}},
    {'name': 'LIMIT_HASH_KEY', 'valueFrom': {'secretKeyRef': {'name': 'lh-secret-raw'}}},
]
if policy == '__SECRET_REF__':
    env.append({'name': 'ASSISTANT_POLICY', 'valueFrom': {'secretKeyRef': {'name': 'pol-secret-raw'}}})
elif policy:
    env.append({'name': 'ASSISTANT_POLICY', 'value': policy})
if model == '__SECRET_REF__':
    env.append({'name': 'ASSISTANT_DRAWING_MODEL', 'valueFrom': {'secretKeyRef': {'name': 'mod-secret-raw'}}})
elif model:
    env.append({'name': 'ASSISTANT_DRAWING_MODEL', 'value': model})
if test_start:
    env.append({'name': 'ASSISTANT_DRAWING_TEST_START', 'value': test_start})
if openai_binding == 'secret':
    env.append({'name': 'ASSISTANT_OPENAI_KEY', 'valueFrom': {'secretKeyRef': {'name': 'oa-secret-raw'}}})
elif openai_binding == 'plain':
    env.append({'name': 'ASSISTANT_OPENAI_KEY', 'value': 'sk-must-never-print'})
if anthropic_binding == 'plain':
    env.append({'name': 'ASSISTANT_ANTHROPIC_KEY', 'value': 'sk-must-never-print'})
status = {}
if latest_created:
    status['latestCreatedRevisionName'] = latest_created
if latest_ready:
    status['latestReadyRevisionName'] = latest_ready
if traffic_json != '__MISSING__':
    status['traffic'] = json.loads(traffic_json)
json.dump({
    'spec': {'template': {
        'metadata': {'annotations': {'autoscaling.knative.dev/maxScale': max_scale}},
        'spec': {'serviceAccountName': sa, 'containers': [{'env': env}]},
    }},
    'status': status,
}, open(path, 'w'))
PY
}

write_full_alerts() {
  cat > "$sandbox/alerts.json" <<'JSON'
[
  {
    "name": "projects/secret-project-123/alertPolicies/1",
    "enabled": true,
    "notificationChannels": ["projects/secret-project-123/notificationChannels/1"],
    "conditions": [{"conditionThreshold": {"filter": "resource.type=\"cloud_run_revision\" resource.labels.service_name=\"sruja-share\" metric.type=\"run.googleapis.com/request_count\" metric.labels.response_code_class=\"5xx\""}}]
  },
  {
    "name": "projects/secret-project-123/alertPolicies/2",
    "enabled": true,
    "notificationChannels": ["projects/secret-project-123/notificationChannels/1"],
    "conditions": [{"conditionThreshold": {"filter": "resource.type=\"cloud_run_revision\" resource.labels.service_name=\"sruja-share\" metric.type=\"run.googleapis.com/request_count\" metric.labels.response_code=\"429\""}}]
  },
  {
    "name": "projects/secret-project-123/alertPolicies/3",
    "enabled": true,
    "notificationChannels": ["projects/secret-project-123/notificationChannels/1"],
    "conditions": [{"conditionMatchedLog": {"filter": "resource.type=\"cloud_run_revision\" resource.labels.service_name=\"sruja-share\" textPayload:\"drawing upstream\""}}]
  }
]
JSON
}

set_healthy_deps() {
  cat > "$sandbox/iam.json" <<'JSON'
{"bindings":[{"role":"roles/secretmanager.secretAccessor","members":["serviceAccount:runtime-acct@secret-project-123.iam.gserviceaccount.com"]}]}
JSON
  cat > "$sandbox/ttl.json" <<'JSON'
[{"name":"projects/secret-project-123/databases/(default)/collectionGroups/uploadCounts/fields/expireAt","ttlConfig":{"state":"ACTIVE"}}]
JSON
  write_full_alerts
}

run_expect_code() {
  local label="$1" want_rc="$2" pattern="$3"
  local output="" rc=0
  output="$(./drawing-preflight.sh 2>&1)" || rc=$?
  if [[ "$rc" != "$want_rc" ]]; then
    echo "FAIL[$label]: expected exit $want_rc, got $rc" >&2
    echo "$output" >&2
    exit 1
  fi
  if ! grep -qE "$pattern" <<< "$output"; then
    echo "FAIL[$label]: missing pattern '$pattern'" >&2
    echo "$output" >&2
    exit 1
  fi
  if grep -qE 'secret-project-123|runtime-acct|deployer-acct|oa-secret-raw|ts-secret-raw|lh-secret-raw|pol-secret-raw|mod-secret-raw|model-id-secret-value|sk-must-never-print|app\.example\.org|notificationChannels/' <<< "$output"; then
    echo "FAIL[$label]: leaked raw identifier or secret value" >&2
    echo "$output" >&2
    exit 1
  fi
  if grep -qE 'versions access|update|create|delete|add-iam-policy-binding' "$sandbox/calls"; then
    echo "FAIL[$label]: unexpected mutating or secret-payload gcloud call" >&2
    exit 1
  fi
  printf '%s' "$output"
}

# 1. Healthy drawing-only config with scoped alerts and notification channels exits 0.
set_healthy_deps
write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' 'model-id-secret-value' '' 'secret'
out="$(run_expect_code 'healthy' 0 'PASS assistant_policy:')"
[[ "$out" == *"PASS secret_iam.ASSISTANT_OPENAI_KEY: direct unconditional"* ]]
[[ "$out" == *"MANUAL secret_iam_effective:"* ]]
[[ "$out" == *"PASS monitoring_alerts.errors:"* ]]
[[ "$out" == *"PASS monitoring_alerts.rate_limits:"* ]]
[[ "$out" == *"PASS monitoring_alerts.drawing_upstream:"* ]]
[[ "$out" == *"MANUAL provider_spend:"* ]]
[[ "$out" == *"Enforce a hard limit"* ]]

# 2. Regression: unrelated run.googleapis.com policy with no notification channel must NOT pass monitoring.
cat > "$sandbox/alerts.json" <<'JSON'
[{"name":"projects/secret-project-123/alertPolicies/9","enabled":true,"conditions":[{"displayName":"unrelated run.googleapis.com service"}]}]
JSON
out="$(run_expect_code 'unrelated alert no channel' 2 'WARN monitoring_alerts\.errors:')"
[[ "$out" != *"PASS monitoring_alerts"* ]]
[[ "$out" == *"WARN monitoring_alerts.rate_limits:"* ]]
[[ "$out" == *"WARN monitoring_alerts.drawing_upstream:"* ]]

# 3. Regression: matching service signals without notification channels must NOT pass monitoring.
cat > "$sandbox/alerts.json" <<'JSON'
[{"name":"projects/secret-project-123/alertPolicies/10","enabled":true,"conditions":[{"conditionMatchedLog":{"filter":"resource.labels.service_name=\"sruja-share\" textPayload:\"drawing upstream\" 429 5xx"}}]}]
JSON
out="$(run_expect_code 'matching alert without channel' 2 'WARN monitoring_alerts\.drawing_upstream:')"
[[ "$out" != *"PASS monitoring_alerts"* ]]

# 4. Regression: missing monitoring policies clearly warn and exit 2.
echo '[]' > "$sandbox/alerts.json"
out="$(run_expect_code 'empty alerts' 2 'WARN monitoring_alerts: no enabled alert policies found')"
[[ "$out" != *"PASS monitoring_alerts"* ]]

# 4a. Regression: negated service_name!= must NOT pass monitoring.
cat > "$sandbox/alerts.json" <<'JSON'
[
  {
    "name": "projects/secret-project-123/alertPolicies/11",
    "enabled": true,
    "notificationChannels": ["projects/secret-project-123/notificationChannels/1"],
    "conditions": [{"conditionThreshold": {"filter": "resource.type=\"cloud_run_revision\" resource.labels.service_name!=\"sruja-share\" metric.type=\"run.googleapis.com/request_count\" metric.labels.response_code_class=\"5xx\""}}]
  },
  {
    "name": "projects/secret-project-123/alertPolicies/12",
    "enabled": true,
    "notificationChannels": ["projects/secret-project-123/notificationChannels/1"],
    "conditions": [{"conditionThreshold": {"filter": "resource.type=\"cloud_run_revision\" resource.labels.service_name!=\"sruja-share\" metric.type=\"run.googleapis.com/request_count\" metric.labels.response_code=\"429\""}}]
  },
  {
    "name": "projects/secret-project-123/alertPolicies/13",
    "enabled": true,
    "notificationChannels": ["projects/secret-project-123/notificationChannels/1"],
    "conditions": [{"conditionMatchedLog": {"filter": "resource.type=\"cloud_run_revision\" resource.labels.service_name!=\"sruja-share\" textPayload:\"drawing upstream\""}}]
  }
]
JSON
out="$(run_expect_code 'negated service_name' 2 'WARN monitoring_alerts\.errors:')"
[[ "$out" != *"PASS monitoring_alerts"* ]]
[[ "$out" == *"WARN monitoring_alerts.rate_limits:"* ]]
[[ "$out" == *"WARN monitoring_alerts.drawing_upstream:"* ]]

# 4b. Regression: split conditions in one policy (service on one, 5xx on another) must NOT pass errors.
cat > "$sandbox/alerts.json" <<'JSON'
[
  {
    "name": "projects/secret-project-123/alertPolicies/14",
    "enabled": true,
    "notificationChannels": ["projects/secret-project-123/notificationChannels/1"],
    "conditions": [
      {"conditionThreshold": {"filter": "resource.type=\"cloud_run_revision\" resource.labels.service_name=\"sruja-share\" metric.type=\"run.googleapis.com/container/cpu/utilizations\""}},
      {"conditionThreshold": {"filter": "resource.type=\"cloud_run_revision\" resource.labels.service_name=\"other-service\" metric.type=\"run.googleapis.com/request_count\" metric.labels.response_code_class=\"5xx\""}}
    ]
  },
  {
    "name": "projects/secret-project-123/alertPolicies/15",
    "enabled": true,
    "notificationChannels": ["projects/secret-project-123/notificationChannels/1"],
    "conditions": [{"conditionThreshold": {"filter": "resource.type=\"cloud_run_revision\" resource.labels.service_name=\"sruja-share\" metric.type=\"run.googleapis.com/request_count\" metric.labels.response_code=\"429\""}}]
  },
  {
    "name": "projects/secret-project-123/alertPolicies/16",
    "enabled": true,
    "notificationChannels": ["projects/secret-project-123/notificationChannels/1"],
    "conditions": [{"conditionMatchedLog": {"filter": "resource.type=\"cloud_run_revision\" resource.labels.service_name=\"sruja-share\" textPayload:\"drawing upstream\""}}]
  }
]
JSON
out="$(run_expect_code 'split conditions across policy' 2 'WARN monitoring_alerts\.errors:')"
[[ "$out" != *"PASS monitoring_alerts.errors"* ]]
[[ "$out" == *"PASS monitoring_alerts.rate_limits:"* ]]
[[ "$out" == *"PASS monitoring_alerts.drawing_upstream:"* ]]

# 4c. Regression: ambiguous/negated syntax (OR, NOT, MQL) must be unverified (WARN), not PASS.
cat > "$sandbox/alerts.json" <<'JSON'
[
  {
    "name": "projects/secret-project-123/alertPolicies/17",
    "enabled": true,
    "notificationChannels": ["projects/secret-project-123/notificationChannels/1"],
    "conditions": [{"conditionThreshold": {"filter": "resource.type=\"cloud_run_revision\" resource.labels.service_name=\"sruja-share\" OR metric.labels.response_code_class=\"5xx\""}}]
  },
  {
    "name": "projects/secret-project-123/alertPolicies/18",
    "enabled": true,
    "notificationChannels": ["projects/secret-project-123/notificationChannels/1"],
    "conditions": [{"conditionThreshold": {"filter": "resource.type=\"cloud_run_revision\" resource.labels.service_name=\"sruja-share\" NOT metric.labels.response_code=\"429\""}}]
  },
  {
    "name": "projects/secret-project-123/alertPolicies/19",
    "enabled": true,
    "notificationChannels": ["projects/secret-project-123/notificationChannels/1"],
    "conditions": [{"conditionMonitoringQueryLanguage": {"query": "fetch cloud_run_revision | filter resource.service_name == 'sruja-share' && 'drawing upstream'"}}]
  }
]
JSON
out="$(run_expect_code 'ambiguous and unsupported queries' 2 'WARN monitoring_alerts\.errors:')"
[[ "$out" != *"PASS monitoring_alerts"* ]]
[[ "$out" == *"WARN monitoring_alerts.rate_limits:"* ]]
[[ "$out" == *"WARN monitoring_alerts.drawing_upstream:"* ]]

# 5. Regression: conditional runtime secretAccessor (expression "false") must NOT pass IAM.
set_healthy_deps
cat > "$sandbox/iam.json" <<'JSON'
{"bindings":[{"role":"roles/secretmanager.secretAccessor","members":["serviceAccount:runtime-acct@secret-project-123.iam.gserviceaccount.com"],"condition":{"title":"never","expression":"false"}}]}
JSON
out="$(run_expect_code 'conditional false runtime grant' 1 'FAIL secret_iam\.ASSISTANT_OPENAI_KEY:')"
[[ "$out" != *"PASS secret_iam"* ]]
[[ "$out" == *"conditional"* ]]

# 6. Regression: IAM checks actual Cloud Run serviceAccountName, not just ACCOUNT env.
set_healthy_deps
write_run 'other-runtime@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' 'model-id-secret-value' '' 'secret'
out="$(run_expect_code 'actual sa differs from iam binding' 1 'FAIL secret_iam\.ASSISTANT_OPENAI_KEY:')"
[[ "$out" != *"PASS secret_iam"* ]]

# 7. Regression: ASSISTANT_POLICY via valueFrom.secretKeyRef is unverified (not unset/disabled) and exits 2.
set_healthy_deps
write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 '__SECRET_REF__' '__SECRET_REF__' '' 'secret'
out="$(run_expect_code 'policy via secretKeyRef' 2 'WARN assistant_policy:.*unverified')"
[[ "$out" != *"unset"* ]]
[[ "$out" != *"disabled"* ]]
[[ "$out" == *"WARN drawing_model:"* ]]
[[ "$out" == *"PASS secret_binding.ASSISTANT_OPENAI_KEY:"* ]]

# 8. Active test window warns and exits 2 without printing timestamp.
set_healthy_deps
now_ts="$(date -u '+%Y-%m-%dT%H:%M:%SZ')"
write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' 'gpt-test' "$now_ts" 'secret'
out="$(run_expect_code 'active test window' 2 'WARN test_window: active')"
! grep -q "$now_ts" <<< "$out"

# 9. Existing failure cases still exit 1.
write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 '{"daily":200,"drawing":{"daily":101,"perAddress":20}}' 'gpt-test' '' 'secret'
run_expect_code 'daily over 100' 1 'FAIL drawing_quota:' >/dev/null

write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' '' '' 'secret'
run_expect_code 'missing model' 1 'FAIL drawing_model:' >/dev/null

write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' 'gpt-test' '' 'plain'
run_expect_code 'plain secret env' 1 'FAIL secret_binding\.ASSISTANT_OPENAI_KEY:' >/dev/null

write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' 'gpt-test' '' 'secret'
cat > "$sandbox/iam.json" <<'JSON'
{"bindings":[{"role":"roles/secretmanager.secretAccessor","members":["serviceAccount:runtime-acct@secret-project-123.iam.gserviceaccount.com","serviceAccount:deployer-acct@secret-project-123.iam.gserviceaccount.com"]}]}
JSON
run_expect_code 'deployer has secret access' 1 'FAIL secret_iam\.TURNSTILE_SECRET_KEY:' >/dev/null

set_healthy_deps
cat > "$sandbox/ttl.json" <<'JSON'
[{"name":"projects/secret-project-123/databases/(default)/collectionGroups/uploadCounts/fields/expireAt","ttlConfig":{"state":"CREATING"}}]
JSON
run_expect_code 'ttl not active' 1 'FAIL firestore_ttl:' >/dev/null

set_healthy_deps
DEPLOYER="$ACCOUNT" run_expect_code 'same principal' 1 'FAIL principals:' >/dev/null

touch "$sandbox/deny_run"
run_expect_code 'cloud run denied' 1 'FAIL cloud_run:' >/dev/null
rm "$sandbox/deny_run"

# 10. Regression: older revision serving 100% traffic, split traffic, missing status.traffic, or unready latest must WARN (exit 2).
set_healthy_deps
write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' 'model-id-secret-value' '' 'secret' '[{"revisionName":"rev-1","percent":100}]'
out="$(run_expect_code 'old revision 100%' 2 'WARN traffic_revisions:')"
[[ "$out" != *"PASS traffic_revisions"* ]]

write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' 'model-id-secret-value' '' 'secret' '[{"latestRevision":true,"percent":50},{"revisionName":"rev-1","percent":50}]'
out="$(run_expect_code 'split traffic' 2 'WARN traffic_revisions:')"
[[ "$out" != *"PASS traffic_revisions"* ]]

write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' 'model-id-secret-value' '' 'secret' '__MISSING__'
out="$(run_expect_code 'missing traffic status' 2 'WARN traffic_revisions:')"
[[ "$out" != *"PASS traffic_revisions"* ]]

write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' 'model-id-secret-value' '' 'secret' '[{"latestRevision":true,"percent":100},{"revisionName":"rev-1","percent":0,"tag":"canary"}]'
out="$(run_expect_code 'older tagged revision 0% traffic' 2 'WARN traffic_revisions:')"
[[ "$out" != *"PASS traffic_revisions"* ]]
[[ "$out" == *"tag URL"* ]]

write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' 'model-id-secret-value' '' 'secret' '[{"latestRevision":true,"percent":100}]' '' 'rev-3' 'rev-2'
out="$(run_expect_code 'latest created not ready' 2 'WARN traffic_revisions:')"
[[ "$out" != *"PASS traffic_revisions"* ]]

# 11. Regression: plaintext provider keys FAIL even when drawing is disabled.
set_healthy_deps
write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 '' '' '' 'plain'
run_expect_code 'plaintext openai key while disabled' 1 'FAIL secret_binding\.ASSISTANT_OPENAI_KEY:' >/dev/null

write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 '' '' '' '' '[{"latestRevision":true,"percent":100}]' 'plain'
run_expect_code 'plaintext anthropic key while disabled' 1 'FAIL secret_binding\.ASSISTANT_ANTHROPIC_KEY:' >/dev/null

# 12. Regression: runtime secretmanager.admin-only or excessive role alongside secretAccessor must FAIL.
set_healthy_deps
write_run 'runtime-acct@secret-project-123.iam.gserviceaccount.com' 5 'drawing-only' 'model-id-secret-value' '' 'secret'
cat > "$sandbox/iam.json" <<'JSON'
{"bindings":[{"role":"roles/secretmanager.admin","members":["serviceAccount:runtime-acct@secret-project-123.iam.gserviceaccount.com"]}]}
JSON
out="$(run_expect_code 'admin-only runtime binding' 1 'FAIL secret_iam\.ASSISTANT_OPENAI_KEY:.*excessive')"
[[ "$out" != *"PASS secret_iam"* ]]

cat > "$sandbox/iam.json" <<'JSON'
{"bindings":[
  {"role":"roles/secretmanager.secretAccessor","members":["serviceAccount:runtime-acct@secret-project-123.iam.gserviceaccount.com"]},
  {"role":"roles/secretmanager.admin","members":["serviceAccount:runtime-acct@secret-project-123.iam.gserviceaccount.com"]}
]}
JSON
out="$(run_expect_code 'accessor plus admin runtime binding' 1 'FAIL secret_iam\.ASSISTANT_OPENAI_KEY:.*excessive')"
[[ "$out" != *"PASS secret_iam"* ]]

echo "Drawing preflight checks passed"
