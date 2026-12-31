#!/usr/bin/env bash
# Read-only preflight check for hosted drawing chat safeguards.
# Inspects only metadata (Cloud Run service config, Secret Manager IAM policies,
# Firestore TTL state and Cloud Monitoring alert policy presence).
# Never reads secret payloads, modifies resources, makes paid calls or prints
# raw config values, emails, credentials or identifiers.
set -euo pipefail

: "${PROJECT_ID:?Set PROJECT_ID to the sharing GCP project id.}"
: "${REGION:?Set REGION to the Cloud Run region.}"
SERVICE="${SERVICE:-sruja-share}"
ACCOUNT="${ACCOUNT:-sruja-share}"
DEPLOYER="${DEPLOYER:-sruja-share-deployer}"

export PREFLIGHT_ACCOUNT="$ACCOUNT"
export PREFLIGHT_DEPLOYER="$DEPLOYER"
export PREFLIGHT_PROJECT_ID="$PROJECT_ID"
export PREFLIGHT_SERVICE="$SERVICE"

status_file="$(mktemp)"
secrets_file="$(mktemp)"
payload_file="$(mktemp)"
trap 'rm -f "$status_file" "$secrets_file" "$payload_file"' EXIT

note() {
  local level="$1" check="$2" detail="$3"
  printf '%s %s: %s\n' "$level" "$check" "$detail"
  if [[ "$level" == "FAIL" ]]; then echo 1 >> "$status_file"; fi
}

if [[ "$ACCOUNT" == "$DEPLOYER" ]]; then
  note FAIL principals "runtime and deployer account names match; keep them separate"
else
  note PASS principals "runtime and deployer account names are distinct"
fi

if ! gcloud run services describe "$SERVICE" --project="$PROJECT_ID" --region="$REGION" --format=json >"$payload_file" 2>/dev/null; then
  note FAIL cloud_run "unable to describe Cloud Run service metadata (check existing read-only access)"
  note MANUAL provider_spend "verify dedicated OpenAI API project, spend limits, billing alerts and retention tier in provider console"
  note MANUAL turnstile_widget "verify Cloudflare Turnstile hostname restriction and rate rules in provider console"
  exit 1
fi

run_report="$(python3 - "$payload_file" "$secrets_file" <<'PY'
import datetime, json, os, re, sys

payload_path, secrets_path = sys.argv[1], sys.argv[2]
project = os.environ['PREFLIGHT_PROJECT_ID']
account = os.environ['PREFLIGHT_ACCOUNT']
deployer = os.environ['PREFLIGHT_DEPLOYER']
runtime_expected = f'{account}@{project}.iam.gserviceaccount.com'
deployer_expected = f'{deployer}@{project}.iam.gserviceaccount.com'

with open(payload_path, encoding='utf-8') as f:
    data = json.load(f)
spec = data.get('spec', {}).get('template', {})
meta = spec.get('metadata', {}).get('annotations', {}) or {}
pod = spec.get('spec', {})
sa = pod.get('serviceAccountName', '')
containers = pod.get('containers', [{}])
env_list = (containers[0].get('env', []) if containers else []) or []

envs = {}
secret_refs = {}
for item in env_list:
    name = item.get('name', '')
    if 'value' in item:
        envs[name] = str(item['value'])
    sec = item.get('valueFrom', {}).get('secretKeyRef', {})
    if sec.get('name'):
        secret_refs[name] = sec['name']

lines = []
def emit(level, check, detail):
    lines.append(f'{level}|{check}|{detail}')

if sa == deployer_expected:
    emit('FAIL', 'service_account', 'Cloud Run runtime uses the deployer principal')
elif sa == runtime_expected:
    emit('PASS', 'service_account', 'Cloud Run runtime uses the dedicated runtime principal')
else:
    emit('WARN', 'service_account', 'Cloud Run runtime differs from expected ACCOUNT name; verify manually')

raw_scale = meta.get('autoscaling.knative.dev/maxScale', '')
if raw_scale.isdigit() and 1 <= int(raw_scale) <= 5:
    emit('PASS', 'max_instances', f'capped at {raw_scale} (<= 5)')
elif raw_scale.isdigit():
    emit('WARN', 'max_instances', f'maxScale={raw_scale} exceeds recommended cap of 5')
else:
    emit('WARN', 'max_instances', 'maxScale annotation missing; verify Cloud Run instance cap')

origin = envs.get('APP_ORIGIN', '')
if origin.startswith('https://'):
    emit('PASS', 'app_origin', 'uses HTTPS')
else:
    emit('FAIL', 'app_origin', 'missing or non-HTTPS APP_ORIGIN')

agent = envs.get('ASSISTANT_DRAWING_AGENT', '')
if not agent or agent == 'responses':
    emit('PASS', 'drawing_agent', 'responses adapter selected')
else:
    emit('FAIL', 'drawing_agent', 'unknown ASSISTANT_DRAWING_AGENT value')

policy_raw = envs.get('ASSISTANT_POLICY', '')
drawing_enabled = False
if not policy_raw:
    emit('PASS', 'assistant_policy', 'unset (hosted drawing and assistant disabled)')
elif policy_raw == 'drawing-only':
    drawing_enabled = True
    emit('PASS', 'assistant_policy', 'drawing-only preset (daily<=100, perAddress<=20, no extra audiences)')
else:
    try:
        pol = json.loads(policy_raw)
        if not isinstance(pol, dict):
            raise ValueError('not object')
        daily = pol.get('daily')
        drawing = pol.get('drawing')
        has_temp = 'temporary' in pol and pol['temporary'] is not None
        has_ws = bool(pol.get('workspaces'))
        if not isinstance(daily, int) or isinstance(daily, bool) or daily <= 0:
            emit('FAIL', 'assistant_policy', 'top-level daily limit missing or invalid')
        if drawing is None:
            emit('PASS', 'drawing_quota', 'drawing audience omitted (disabled)')
        elif isinstance(drawing, dict) and set(drawing.keys()).issubset({'daily', 'perAddress'}):
            d_daily = drawing.get('daily')
            d_addr = drawing.get('perAddress')
            ok_daily = isinstance(d_daily, int) and not isinstance(d_daily, bool) and 1 <= d_daily <= 100
            ok_addr = isinstance(d_addr, int) and not isinstance(d_addr, bool) and 1 <= d_addr <= 20
            if ok_daily and ok_addr:
                drawing_enabled = True
                emit('PASS', 'drawing_quota', f'valid (daily={d_daily}<=100, perAddress={d_addr}<=20)')
            else:
                emit('FAIL', 'drawing_quota', 'drawing limits out of safe bounds (daily 1-100, perAddress 1-20)')
        else:
            emit('FAIL', 'drawing_quota', 'invalid drawing budget shape')
        emit('WARN' if (has_temp or has_ws) else 'PASS', 'extra_audiences', f'temporary={has_temp}, workspaces={has_ws}')
    except Exception:
        emit('FAIL', 'assistant_policy', 'invalid JSON')

model = envs.get('ASSISTANT_DRAWING_MODEL', '')
model_valid = bool(re.fullmatch(r'[a-zA-Z0-9._:-]{1,128}', model))
if drawing_enabled:
    if model_valid:
        emit('PASS', 'drawing_model', 'configured with valid identifier format')
    else:
        emit('FAIL', 'drawing_model', 'missing or invalid ASSISTANT_DRAWING_MODEL while drawing is enabled')
else:
    emit('PASS', 'drawing_model', 'not required while drawing is disabled' if not model else 'present while drawing is disabled')

test_start = envs.get('ASSISTANT_DRAWING_TEST_START', '')
if not test_start:
    emit('PASS', 'test_window', 'unset (no extra 7-day Workspace test budget)')
elif not re.fullmatch(r'\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z', test_start):
    emit('FAIL', 'test_window', 'invalid UTC ISO timestamp format')
else:
    try:
        canonical = test_start if '.' in test_start else test_start.replace('Z', '.000Z')
        start = datetime.datetime.strptime(canonical, '%Y-%m-%dT%H:%M:%S.%fZ').replace(tzinfo=datetime.timezone.utc)
        now = datetime.datetime.now(datetime.timezone.utc)
        delta_days = (now - start).total_seconds() / 86400.0
        if 0 <= delta_days < 7:
            emit('WARN', 'test_window', f'active (day {int(delta_days) + 1} of 7; extra 100/account and 200/team per 24h)')
        elif delta_days < 0:
            emit('WARN', 'test_window', 'scheduled in the future (extra 100/account and 200/team per 24h when active)')
        else:
            emit('PASS', 'test_window', 'expired (ordinary limits apply; consider unsetting)')
    except ValueError:
        emit('FAIL', 'test_window', 'invalid calendar date')

required_secrets = ['TURNSTILE_SECRET_KEY', 'LIMIT_HASH_KEY']
if drawing_enabled:
    required_secrets.append('ASSISTANT_OPENAI_KEY')

bound_for_iam = []
for env_name in required_secrets:
    if env_name in secret_refs:
        emit('PASS', f'secret_binding.{env_name}', 'bound via Secret Manager reference')
        bound_for_iam.append((env_name, secret_refs[env_name]))
    elif env_name in envs:
        emit('FAIL', f'secret_binding.{env_name}', 'configured as plain env var instead of Secret Manager reference')
    else:
        emit('FAIL', f'secret_binding.{env_name}', 'missing binding')

if envs.get('TURNSTILE_HOSTNAME', ''):
    emit('PASS', 'turnstile_hostname', 'set')
else:
    emit('WARN', 'turnstile_hostname', 'unset (acceptable only if serving multiple origins)')

with open(secrets_path, 'w', encoding='utf-8') as f:
    for env_name, sec_name in bound_for_iam:
        f.write(f'{env_name}\t{sec_name}\n')

print('\n'.join(lines))
PY
)"

while IFS='|' read -r level check detail; do
  [[ -n "$level" ]] && note "$level" "$check" "$detail"
done <<< "$run_report"

while IFS=$'\t' read -r env_name sec_name; do
  [[ -n "$env_name" && -n "$sec_name" ]] || continue
  if ! gcloud secrets get-iam-policy "$sec_name" --project="$PROJECT_ID" --format=json >"$payload_file" 2>/dev/null; then
    note WARN "secret_iam.$env_name" "unable to read IAM policy metadata"
    continue
  fi
  iam_status="$(python3 - "$payload_file" "$env_name" <<'PY'
import json, os, sys
payload_path, env_name = sys.argv[1], sys.argv[2]
project = os.environ['PREFLIGHT_PROJECT_ID']
runtime = f"serviceAccount:{os.environ['PREFLIGHT_ACCOUNT']}@{project}.iam.gserviceaccount.com"
deployer = f"serviceAccount:{os.environ['PREFLIGHT_DEPLOYER']}@{project}.iam.gserviceaccount.com"
with open(payload_path, encoding='utf-8') as f:
    data = json.load(f)
accessors = set()
for binding in data.get('bindings', []) or []:
    if binding.get('role') in {'roles/secretmanager.secretAccessor', 'roles/secretmanager.admin', 'roles/owner', 'roles/editor'}:
        accessors.update(binding.get('members', []) or [])
if 'allUsers' in accessors or 'allAuthenticatedUsers' in accessors:
    print(f'FAIL|secret_iam.{env_name}|public principal has secret access')
elif deployer in accessors:
    print(f'FAIL|secret_iam.{env_name}|deployer principal has secret accessor/admin access')
elif runtime not in accessors:
    print(f'FAIL|secret_iam.{env_name}|runtime principal missing secret accessor role')
else:
    print(f'PASS|secret_iam.{env_name}|runtime has access; deployer and public principals do not')
PY
)"
  IFS='|' read -r level check detail <<< "$iam_status"
  note "$level" "$check" "$detail"
done < "$secrets_file"

if gcloud firestore fields ttls list --project="$PROJECT_ID" --format=json >"$payload_file" 2>/dev/null; then
  ttl_status="$(python3 - "$payload_file" <<'PY'
import json, re, sys
with open(sys.argv[1], encoding='utf-8') as f:
    fields = json.load(f)
for field in fields:
    name = field.get('name', '')
    if re.search(r'/collectionGroups/uploadCounts/fields/expireAt$', name):
        state = str(field.get('ttlConfig', {}).get('state', 'UNKNOWN')).upper()
        if state == 'ACTIVE':
            print('PASS|firestore_ttl|uploadCounts.expireAt is ACTIVE')
        else:
            print(f'FAIL|firestore_ttl|uploadCounts.expireAt state is {state}')
        break
else:
    print('FAIL|firestore_ttl|uploadCounts.expireAt TTL policy not found')
PY
)"
  IFS='|' read -r level check detail <<< "$ttl_status"
  note "$level" "$check" "$detail"
else
  note WARN firestore_ttl "unable to inspect Firestore TTL metadata"
fi

if gcloud monitoring policies list --project="$PROJECT_ID" --format=json >"$payload_file" 2>/dev/null; then
  alert_status="$(python3 - "$payload_file" <<'PY'
import json, os, sys
service = os.environ['PREFLIGHT_SERVICE']
with open(sys.argv[1], encoding='utf-8') as f:
    policies = json.load(f) or []
enabled = [p for p in policies if p.get('enabled', True)]
matched = 0
for p in enabled:
    blob = json.dumps(p.get('conditions', []))
    if service in blob or 'drawing upstream' in blob or '429' in blob or 'run.googleapis.com' in blob:
        matched += 1
if matched > 0:
    print(f'PASS|monitoring_alerts|{matched} enabled alert policy/policies match Cloud Run or drawing signals')
else:
    print('WARN|monitoring_alerts|no enabled alert policies matched Cloud Run, 429 or drawing upstream signals')
PY
)"
  IFS='|' read -r level check detail <<< "$alert_status"
  note "$level" "$check" "$detail"
else
  note WARN monitoring_alerts "unable to inspect Cloud Monitoring alert policies"
fi

note MANUAL provider_spend "verify dedicated OpenAI API project, hard/soft monthly spend limits, billing alerts and retention tier in provider console"
note MANUAL turnstile_widget "verify Cloudflare Turnstile hostname restriction and rate rules in provider console"

if [[ -s "$status_file" ]]; then
  exit 1
fi
