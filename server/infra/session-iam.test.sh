#!/usr/bin/env bash
# Exercise only the IAM step, with no cloud credentials or network.
set -euo pipefail
cd "$(dirname "$0")"
sandbox=$(mktemp -d)
trap 'rm -rf "$sandbox"' EXIT
export sandbox PROJECT_ID=test-project ACCOUNT=test-runtime DEPLOYER=test-deployer
export PATH="$sandbox:/usr/bin:/bin"
cat > "$sandbox/gcloud" <<'MOCK'
#!/bin/bash
set -eu
echo "$*" >> "$sandbox/log"
case "$1 $2 $3" in
  'iam roles list')
    [[ ! -f "$sandbox/denied" ]] || exit 1
    if [[ -f "$sandbox/role" ]]; then echo projects/test-project/roles/srujaShareFirebaseSession; fi ;;
  'iam roles create')
    [[ "$4" == srujaShareFirebaseSession && "$*" == *"--project=test-project "* ]]
    [[ "${!#}" == --permissions=firebaseauth.users.get,firebaseauth.users.update ]]
    printf 'GA\t\tfirebaseauth.users.update;firebaseauth.users.get\n' > "$sandbox/role" ;;
  'iam roles describe')
    [[ "$4" == srujaShareFirebaseSession && "$5" == --project=test-project ]]
    cat "$sandbox/role" ;;
  'projects add-iam-policy-binding test-project')
    [[ "$4" == --condition=None ]]
    [[ "$5" == --member=serviceAccount:test-runtime@test-project.iam.gserviceaccount.com ]]
    [[ "$6" == --role=projects/test-project/roles/srujaShareFirebaseSession ]] ;;
  *) exit 1 ;;
esac
MOCK
chmod +x "$sandbox/gcloud"
./session-iam.sh
./session-iam.sh
[[ $(grep -c '^iam roles create ' "$sandbox/log") == 1 ]]
[[ $(grep -c '^projects add-iam-policy-binding ' "$sandbox/log") == 2 ]]

refuse() {
  : > "$sandbox/log"
  if ./session-iam.sh; then echo "Unexpected success" >&2; exit 1; fi
  if grep -Eq '^(projects |iam roles (create|update) )' "$sandbox/log"; then exit 1; fi
}
for value in $'GA\t\tfirebaseauth.users.get' \
  $'GA\t\tfirebaseauth.users.get;firebaseauth.users.update;firebaseauth.users.delete' \
  $'DISABLED\t\tfirebaseauth.users.get;firebaseauth.users.update' \
  $'GA\tTrue\tfirebaseauth.users.get;firebaseauth.users.update'; do
  echo "$value" > "$sandbox/role"
  refuse
done
rm "$sandbox/role"
DEPLOYER="$ACCOUNT" refuse
touch "$sandbox/denied"
refuse
echo "Session IAM checks passed"
