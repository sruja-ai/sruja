#!/usr/bin/env bash
# Can also repair an existing deployment without running the rest of setup.
set -euo pipefail
: "${PROJECT_ID:?Set PROJECT_ID to the sharing project id.}"
account="${ACCOUNT:-sruja-share}"
if [[ "$account" == "${DEPLOYER:-sruja-share-deployer}" ]]; then
  echo "Use distinct runtime and deployer accounts." >&2
  exit 1
fi
role=srujaShareFirebaseSession
name="projects/$PROJECT_ID/roles/$role"
read_user=firebaseauth.users.get
write_user=firebaseauth.users.update

# A failed lookup must not be mistaken for an empty result.
existing=$(gcloud iam roles list --project="$PROJECT_ID" --show-deleted \
  --filter="name=$name" --format='value(name)')
if [[ -z "$existing" ]]; then
  gcloud iam roles create "$role" --project="$PROJECT_ID" \
    --title="Sruja Share Firebase session" --stage=GA \
    --description="Read Firebase users for revocation checks and update Workspace claims for team sharing." \
    --permissions="$read_user,$write_user"
fi

# Never broaden an existing role or bind one with extra permissions.
actual=$(gcloud iam roles describe "$role" --project="$PROJECT_ID" \
  --format='value(stage,deleted,includedPermissions)')
case "$actual" in
  GA$'\t\t'"$read_user;$write_user"|GA$'\t\t'"$write_user;$read_user") ;;
  *)
    echo "Inspect $name before binding. Expected an active GA role with only $read_user and $write_user." >&2
    exit 1 ;;
esac

gcloud projects add-iam-policy-binding "$PROJECT_ID" --condition=None \
  --member="serviceAccount:$account@$PROJECT_ID.iam.gserviceaccount.com" \
  --role="$name" --quiet --format=none
