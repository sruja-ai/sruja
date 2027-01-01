#!/usr/bin/env bash
# Read-only preflight check for hosted drawing chat safeguards.
# Inspects only metadata (Cloud Run service config, Secret Manager direct
# secret-level IAM policies, Firestore TTL state and Cloud Monitoring alert
# policy coverage). Never reads secret payloads, modifies resources, makes
# paid calls or prints raw config values, emails, credentials or identifiers.
#
# Exit codes:
#   0  All automated checks reported PASS (manual checks are still required).
#   1  One or more automated checks reported FAIL (blocking gap or lookup error).
#   2  No FAIL, but one or more automated checks reported WARN/unverified.
#      Do NOT treat exit code 2 as approval.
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

fail_file="$(mktemp)"
warn_file="$(mktemp)"
secrets_file="$(mktemp)"
sa_file="$(mktemp)"
payload_file="$(mktemp)"
trap 'rm -f "$fail_file" "$warn_file" "$secrets_file" "$sa_file" "$payload_file"' EXIT

note() {
  local level="$1" check="$2" detail="$3"
  printf '%s %s: %s\n' "$level" "$check" "$detail"
  if [[ "$level" == "FAIL" ]]; then echo 1 >> "$fail_file"; fi
  if [[ "$level" == "WARN" ]]; then echo 1 >> "$warn_file"; fi
}

if [[ "$ACCOUNT" == "$DEPLOYER" ]]; then
  note FAIL principals "runtime and deployer account names match; keep them separate"
else
  note PASS principals "runtime and deployer account names are distinct"
fi

if ! gcloud run services describe "$SERVICE" --project="$PROJECT_ID" --region="$REGION" --format=json >"$payload_file" 2>/dev/null; then
  note FAIL cloud_run "unable to describe Cloud Run service metadata (check existing read-only access)"
  note MANUAL secret_iam_effective "verify effective IAM for inherited project/folder/org roles, conditional bindings and custom roles"
  note MANUAL provider_spend "verify dedicated OpenAI API project, Enforce a hard limit (separately from spend alerts), billing alerts and retention tier in provider console"
  note MANUAL turnstile_widget "verify Cloudflare Turnstile hostname restriction and rate rules in provider console"
  exit 1
fi

run_report="$(python3 - "$payload_file" "$secrets_file" "$sa_file" <<'PY'
import datetime, json, os, re, sys

payload_path, secrets_path, sa_path = sys.argv[1], sys.argv[2], sys.argv[3]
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
sa = str(pod.get('serviceAccountName', '') or '').strip()
containers = pod.get('containers', [{}])
env_list = (containers[0].get('env', []) if containers else []) or []

with open(sa_path, 'w', encoding='utf-8') as f:
    f.write(sa)

envs = {}
secret_refs = {}
value_from_vars = set()
for item in env_list:
    name = item.get('name', '')
    if not name:
        continue
    if 'valueFrom' in item and item['valueFrom'] is not None:
        value_from_vars.add(name)
        sec = (item.get('valueFrom') or {}).get('secretKeyRef', {}) or {}
        if sec.get('name'):
            secret_refs[name] = str(sec['name'])
    elif 'value' in item:
        envs[name] = str(item['value'])

lines = []
def emit(level, check, detail):
    lines.append(f'{level}|{check}|{detail}')

status = data.get('status') or {}
traffic = status.get('traffic')
latest_created = str(status.get('latestCreatedRevisionName', '') or '').strip()
latest_ready = str(status.get('latestReadyRevisionName', '') or '').strip()
if not isinstance(traffic, list) or not traffic:
    emit('WARN', 'traffic_revisions', 'status.traffic missing; cannot confirm which revision serves traffic (verify all serving revisions manually)')
else:
    serving = [t for t in traffic if isinstance(t, dict) and isinstance(t.get('percent'), int) and not isinstance(t.get('percent'), bool) and t.get('percent', 0) > 0]
    total_pct = sum(t.get('percent', 0) for t in serving)
    non_latest = [
        t for t in serving
        if not t.get('latestRevision') and not (latest_ready and t.get('revisionName') == latest_ready)
    ]
    non_latest_tagged = [
        t for t in traffic
        if isinstance(t, dict) and str(t.get('tag', '') or '').strip()
        and not t.get('latestRevision') and not (latest_ready and t.get('revisionName') == latest_ready)
    ]
    if total_pct != 100:
        emit('WARN', 'traffic_revisions', f'serving traffic totals {total_pct}%, not 100%; verify all serving revisions manually')
    elif non_latest:
        emit('WARN', 'traffic_revisions', 'older or pinned revision serves traffic; latest template checks do not cover all serving revisions')
    elif non_latest_tagged:
        emit('WARN', 'traffic_revisions', 'older or pinned revision has a traffic tag URL and remains directly reachable; remove old tags or verify manually')
    elif latest_created and latest_ready and latest_created != latest_ready:
        emit('WARN', 'traffic_revisions', 'latest created revision is not the latest ready revision; verify serving revision config manually')
    else:
        emit('PASS', 'traffic_revisions', '100% of traffic routes to the latest ready revision with no older tagged revisions')

if not sa:
    emit('WARN', 'service_account', 'Cloud Run serviceAccountName missing; default runtime principal must be verified manually')
elif sa == deployer_expected:
    emit('FAIL', 'service_account', 'Cloud Run runtime uses the deployer principal')
elif sa == runtime_expected:
    emit('PASS', 'service_account', 'Cloud Run runtime uses the dedicated runtime principal')
else:
    emit('WARN', 'service_account', 'Cloud Run runtime differs from expected ACCOUNT name; IAM checks will inspect the actual runtime principal')

raw_scale = str(meta.get('autoscaling.knative.dev/maxScale', '') or '')
if raw_scale.isdigit() and 1 <= int(raw_scale) <= 5:
    emit('PASS', 'max_instances', f'capped at {raw_scale} (<= 5)')
elif raw_scale.isdigit():
    emit('WARN', 'max_instances', f'maxScale={raw_scale} exceeds recommended cap of 5')
else:
    emit('WARN', 'max_instances', 'maxScale annotation missing; verify Cloud Run instance cap')

if 'APP_ORIGIN' in value_from_vars:
    emit('WARN', 'app_origin', 'supplied via valueFrom; unverified without reading payload')
else:
    origin = envs.get('APP_ORIGIN', '')
    if origin.startswith('https://'):
        emit('PASS', 'app_origin', 'uses HTTPS')
    else:
        emit('FAIL', 'app_origin', 'missing or non-HTTPS APP_ORIGIN')

if 'ASSISTANT_DRAWING_AGENT' in value_from_vars:
    emit('WARN', 'drawing_agent', 'supplied via valueFrom; unverified without reading payload')
else:
    agent = envs.get('ASSISTANT_DRAWING_AGENT', '')
    if not agent or agent == 'responses':
        emit('PASS', 'drawing_agent', 'responses adapter selected')
    else:
        emit('FAIL', 'drawing_agent', 'unknown ASSISTANT_DRAWING_AGENT value')

drawing_enabled = False
policy_unverified = False
if 'ASSISTANT_POLICY' in value_from_vars:
    policy_unverified = True
    emit('WARN', 'assistant_policy', 'supplied via secretKeyRef/valueFrom; unverified without reading secret payload')
    emit('WARN', 'drawing_quota', 'unverified because ASSISTANT_POLICY is supplied via secretKeyRef/valueFrom')
else:
    policy_raw = envs.get('ASSISTANT_POLICY', '')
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

if 'ASSISTANT_DRAWING_MODEL' in value_from_vars:
    emit('WARN', 'drawing_model', 'supplied via valueFrom; unverified without reading payload')
else:
    model = envs.get('ASSISTANT_DRAWING_MODEL', '')
    model_valid = bool(re.fullmatch(r'[a-zA-Z0-9._:-]{1,128}', model))
    if drawing_enabled:
        if model_valid:
            emit('PASS', 'drawing_model', 'configured with valid identifier format')
        else:
            emit('FAIL', 'drawing_model', 'missing or invalid ASSISTANT_DRAWING_MODEL while drawing is enabled')
    elif policy_unverified:
        emit('WARN', 'drawing_model', 'configured with valid identifier format; policy unverified' if model_valid else 'missing or invalid while ASSISTANT_POLICY is unverified')
    else:
        emit('PASS', 'drawing_model', 'not required while drawing is disabled' if not model else 'present while drawing is disabled')

if 'ASSISTANT_DRAWING_TEST_START' in value_from_vars:
    emit('WARN', 'test_window', 'supplied via valueFrom; unverified without reading payload')
else:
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
for key_name in ('ASSISTANT_OPENAI_KEY', 'ASSISTANT_ANTHROPIC_KEY'):
    if (key_name == 'ASSISTANT_OPENAI_KEY' and drawing_enabled) or key_name in envs or key_name in secret_refs or key_name in value_from_vars:
        required_secrets.append(key_name)

bound_for_iam = []
for env_name in required_secrets:
    if env_name in secret_refs:
        emit('PASS', f'secret_binding.{env_name}', 'bound via Secret Manager reference')
        bound_for_iam.append((env_name, secret_refs[env_name]))
    elif env_name in value_from_vars:
        emit('WARN', f'secret_binding.{env_name}', 'supplied via non-secretKeyRef valueFrom; verify manually')
    elif env_name in envs:
        emit('FAIL', f'secret_binding.{env_name}', 'configured as plain env var instead of Secret Manager reference')
    else:
        emit('FAIL', f'secret_binding.{env_name}', 'missing binding')

if policy_unverified and 'ASSISTANT_OPENAI_KEY' not in required_secrets:
    emit('WARN', 'secret_binding.ASSISTANT_OPENAI_KEY', 'not bound while ASSISTANT_POLICY is unverified')

if 'TURNSTILE_HOSTNAME' in value_from_vars:
    emit('WARN', 'turnstile_hostname', 'supplied via valueFrom; unverified without reading payload')
elif envs.get('TURNSTILE_HOSTNAME', ''):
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
    note WARN "secret_iam.$env_name" "unable to read direct secret-level IAM policy metadata"
    continue
  fi
  iam_status="$(python3 - "$payload_file" "$sa_file" "$env_name" <<'PY'
import json, os, sys
payload_path, sa_path, env_name = sys.argv[1], sys.argv[2], sys.argv[3]
project = os.environ['PREFLIGHT_PROJECT_ID']
with open(sa_path, encoding='utf-8') as f:
    actual_sa = f.read().strip()
runtime = f'serviceAccount:{actual_sa}' if actual_sa else ''
deployer = f"serviceAccount:{os.environ['PREFLIGHT_DEPLOYER']}@{project}.iam.gserviceaccount.com"
with open(payload_path, encoding='utf-8') as f:
    data = json.load(f)

required_role = 'roles/secretmanager.secretAccessor'
excessive_roles = {
    'roles/secretmanager.admin',
    'roles/owner',
    'roles/editor',
}
uncond_accessors = set()
cond_accessors = set()
all_excessive = set()
custom_role_present = False
for binding in data.get('bindings', []) or []:
    role = str(binding.get('role', '') or '')
    members = binding.get('members', []) or []
    has_condition = bool(binding.get('condition'))
    if role.startswith('projects/') or role.startswith('organizations/'):
        custom_role_present = True
    if role == required_role:
        if has_condition:
            cond_accessors.update(members)
        else:
            uncond_accessors.update(members)
    elif role in excessive_roles:
        all_excessive.update(members)

all_privileged = uncond_accessors | cond_accessors | all_excessive
if 'allUsers' in all_privileged or 'allAuthenticatedUsers' in all_privileged:
    print(f'FAIL|secret_iam.{env_name}|direct secret-level binding grants public access')
elif deployer in all_privileged:
    print(f'FAIL|secret_iam.{env_name}|direct secret-level binding grants deployer privileged access')
elif not runtime:
    print(f'WARN|secret_iam.{env_name}|actual Cloud Run serviceAccountName missing; cannot match direct binding')
elif runtime in all_excessive:
    print(f'FAIL|secret_iam.{env_name}|direct secret-level binding grants runtime an excessive privileged role (require only roles/secretmanager.secretAccessor)')
elif runtime not in uncond_accessors:
    if runtime in cond_accessors:
        print(f'FAIL|secret_iam.{env_name}|no direct unconditional runtime secretAccessor binding (only conditional binding present; verify effective IAM manually)')
    else:
        print(f'FAIL|secret_iam.{env_name}|no direct unconditional runtime secretAccessor binding found (verify effective IAM manually)')
elif custom_role_present:
    print(f'WARN|secret_iam.{env_name}|direct unconditional runtime secretAccessor binding found, but custom role binding present (verify effective IAM manually)')
else:
    print(f'PASS|secret_iam.{env_name}|direct unconditional secret-level roles/secretmanager.secretAccessor binding grants runtime access; no direct excessive, deployer or public binding found')
PY
)"
  IFS='|' read -r level check detail <<< "$iam_status"
  note "$level" "$check" "$detail"
done < "$secrets_file"

note MANUAL secret_iam_effective "verify effective IAM for inherited project/folder/org roles, conditional bindings and custom roles (this script checks direct unconditional secret-level bindings only)"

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
  alert_report="$(python3 - "$payload_file" <<'PY'
import json, os, re, sys
service = os.environ['PREFLIGHT_SERVICE']
with open(sys.argv[1], encoding='utf-8') as f:
    policies = json.load(f) or []
enabled = [p for p in policies if p.get('enabled', True)]
if not enabled:
    print('WARN|monitoring_alerts|no enabled alert policies found')
    sys.exit(0)

def supported_conditions(policy):
    """Yield (query_text, supported_bool) per condition. Never concatenate across conditions."""
    for cond in policy.get('conditions', []) or []:
        if not isinstance(cond, dict):
            continue
        matched = False
        for section in ('conditionThreshold', 'conditionMatchedLog'):
            val = (cond.get(section) or {}).get('filter')
            if isinstance(val, str) and val.strip():
                matched = True
                yield val.strip(), True
        if not matched:
            for section, field in (
                ('conditionAbsent', 'filter'),
                ('conditionMonitoringQueryLanguage', 'query'),
                ('conditionPrometheusQueryLanguage', 'query'),
            ):
                val = (cond.get(section) or {}).get(field)
                if isinstance(val, str) and val.strip():
                    yield val.strip(), False

# Only accept flat conjunctive filter strings with no negation, disjunction, grouping or regex ops.
ambiguous_syntax = re.compile(r'\b(?:OR|NOT)\b|\|\||!=|=~|!~|[()|;\n]|(?:^|\s)-[A-Za-z_(]', re.I)
svc_any = re.compile(r'resource\.labels?\.service_name\b')
svc_eq = re.compile(r'resource\.labels?\.service_name\s*=\s*"([^"]*)"')

def exact_service_match(query, service):
    if ambiguous_syntax.search(query):
        return False
    total = len(svc_any.findall(query))
    matches = svc_eq.findall(query)
    return total > 0 and total == len(matches) and all(v == service for v in matches)

categories = [
    ('errors', re.compile(r'(?:metric\.labels\.response_code_class\s*=\s*"5xx"|metric\.labels\.response_code\s*=\s*"5\d\d"|severity\s*(?:>=|=)\s*"(?:ERROR|CRITICAL|ALERT|EMERGENCY)")')),
    ('rate_limits', re.compile(r'metric\.labels\.response_code\s*=\s*"429"')),
    ('drawing_upstream', re.compile(r'textPayload\s*[:=]\s*"drawing upstream"')),
]

lines = []
for name, sig in categories:
    has_scoped_with_channel = False
    has_scoped_without_channel = False
    has_unverified_query = False
    for p in enabled:
        channels = [c for c in (p.get('notificationChannels') or []) if isinstance(c, str) and c.strip()]
        for query, is_supported in supported_conditions(p):
            if not is_supported or ambiguous_syntax.search(query):
                if service in query or sig.search(query):
                    has_unverified_query = True
                continue
            if not exact_service_match(query, service) or not sig.search(query):
                continue
            if channels:
                has_scoped_with_channel = True
            else:
                has_scoped_without_channel = True
    if has_scoped_with_channel:
        lines.append(f'PASS|monitoring_alerts.{name}|enabled simple service-scoped condition with notification channel found')
    elif has_scoped_without_channel:
        lines.append(f'WARN|monitoring_alerts.{name}|enabled service-scoped policy found but missing notification channels')
    elif has_unverified_query:
        lines.append(f'WARN|monitoring_alerts.{name}|only ambiguous, negated or unsupported query syntax matched; verify manually')
    else:
        lines.append(f'WARN|monitoring_alerts.{name}|no enabled service-scoped policy with notification channel matched')

print('\n'.join(lines))
PY
)"
  while IFS='|' read -r level check detail; do
    [[ -n "$level" ]] && note "$level" "$check" "$detail"
  done <<< "$alert_report"
else
  note WARN monitoring_alerts "unable to inspect Cloud Monitoring alert policies"
fi

note MANUAL monitoring_thresholds "verify alert thresholds, evaluation windows and notification channel delivery manually"
note MANUAL provider_spend "verify dedicated OpenAI API project, Enforce a hard limit (separately from spend alerts), billing alerts and retention tier in provider console"
note MANUAL turnstile_widget "verify Cloudflare Turnstile hostname restriction and rate rules in provider console"

if [[ -s "$fail_file" ]]; then
  exit 1
fi
if [[ -s "$warn_file" ]]; then
  exit 2
fi
