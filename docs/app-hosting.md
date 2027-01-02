# Publishing the app and the home page to Firebase Hosting

The `publish-sites` job in `.github/workflows/ci.yml` publishes the app and the home page (`site/`) after each checked
merge to `main`, to the two sites named in `firebase.json`. It signs in to Google as an
account of its own that can only publish websites, so it cannot change the share service. No key is stored: GitHub is
trusted through a Workload Identity pool that accepts this one job.

```sh
export PROJECT_ID=your-project
export REPO=sruja-ai/sruja
export NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
export PUBLISHER=sruja-app-publisher@$PROJECT_ID.iam.gserviceaccount.com

gcloud iam service-accounts create sruja-app-publisher --project="$PROJECT_ID"
gcloud projects add-iam-policy-binding "$PROJECT_ID" --condition=None \
  --member="serviceAccount:$PUBLISHER" --role="roles/firebasehosting.admin"

# A separate pool: the share service's pool lets every job it accepts act as the share deployer.
gcloud iam workload-identity-pools create github-app --location=global --project="$PROJECT_ID"
gcloud iam workload-identity-pools providers create-oidc github \
  --location=global --project="$PROJECT_ID" --workload-identity-pool=github-app \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository" \
  --attribute-condition="assertion.repository=='$REPO' && assertion.ref=='refs/heads/main' && assertion.workflow_ref=='$REPO/.github/workflows/ci.yml@refs/heads/main' && assertion.event_name=='push' && has(assertion.environment) && assertion.environment=='app-hosting'"
gcloud iam service-accounts add-iam-policy-binding "$PUBLISHER" \
  --project="$PROJECT_ID" --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/$NUMBER/locations/global/workloadIdentityPools/github-app/attribute.repository/$REPO"
```

In the GitHub repository, create the `app-hosting` environment, allow only `main` to deploy to it, and set:

| Kind | Name | Value |
| --- | --- | --- |
| Environment secret | `APP_PUBLISHER_IDENTITY_PROVIDER` | `projects/<number>/locations/global/workloadIdentityPools/github-app/providers/github` |
| Environment secret | `APP_PUBLISHER_SERVICE_ACCOUNT` | `sruja-app-publisher@<project>.iam.gserviceaccount.com` |
| Repository variable | `PUBLISH_TO_FIREBASE` | `1`. Without it the job does not run |

The job also keeps the asset files of the last 20 builds online (`scripts/keep-recent-assets.sh`), so a page opened before an
update can still open its panels. The site stores its last 20 releases, which keeps that inside the free storage.

To go back to an earlier version, use **Release history** for that site in the Firebase console. The next merge to `main`
publishes again.

To rehearse the website publish with the `/d/**` forwarding rule on a preview channel before #1500 lands, follow [Rehearse the website publish with the `/d/**` rule (#1491)](sharing-deploy.md#rehearse-the-website-publish-with-the-d-rule-1491).
