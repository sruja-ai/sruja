# Putting the share service out (GCP)

The share service lives in [`server/`](../server/README.md). It runs on Cloud Run in front of a private
Cloud Storage bucket for encrypted snapshots. Firestore stores readable Workspace publications,
version history and upload counts. This page is the whole list of
what a person must do outside the repository. Nothing here is written into the repository except what
is public.

The service is **serverless**: Cloud Run scales to zero when no one is sharing, and is capped at five
instances so cost cannot run away.

The parts team links gained on 15 December — versions, watching, and telling a publish to a chat channel —
need nothing on this page beyond what is already listed. The posts to a channel are ordinary fetches with no
key of their own; the hosts a channel may sit on are named in the service's code; the TTL that takes a
link's versions away in time is made by `setup.sh` in step 3. A stack put out before that date gains the
TTL by running the script once more; it is safe to run again.

## Owner-only steps

Each step is one command or one setting. Steps 1–3 are a person on Google Cloud; 4–5 are a person on
Cloudflare's Turnstile dashboard (Turnstile works whether or not the rest of the stack is
Cloudflare); 6–8 are a person on GitHub.

### 1. Pick a project and turn on billing

Prefer a dedicated project. Setup replaces Firestore rules with deny-all and grants three
project-wide roles. The runtime can read and write Firestore data (`roles/datastore.user`)
and read and update existing Firebase Authentication users (`srujaShareFirebaseSession`).
The deployer can redeploy every Cloud Run service (`roles/run.admin`).

Only reuse a project if its Firebase users, Firestore data, rules and Cloud Run services
can share those access boundaries. The default database must be absent or in Native mode. The
project that holds the Drive OAuth client is often that project. Check before you commit to it:

```sh
export PROJECT_ID=sruja-share   # or the id of the project you are reusing
gcloud firestore databases list --project="$PROJECT_ID"   # none, or Native mode
gcloud run services list --project="$PROJECT_ID"          # nothing you would lose
```

If the first command offers to turn the Firestore API on, no one has used Firestore there — that
passes. Do not reuse a project whose default database is in Datastore mode: it cannot be switched.
`setup.sh` would skip making the database, and the share service would run with no upload limit and
no team links.

```sh
gcloud projects create "$PROJECT_ID" --name="Sruja share"   # skip this line when reusing
gcloud billing projects link "$PROJECT_ID" --billing-account=XXXXXX-XXXXXX-XXXXXX   # skip when billing is already linked
gcloud config set project "$PROJECT_ID"
```

Use whatever project id you like. Everything below takes `PROJECT_ID` from that project.

### 2. Pick one region

Pick **one** region for Cloud Run, the bucket and Firestore. For example `us-central1`. All three
must be in the same region.

### 3. Make the resources

```sh
export PROJECT_ID=sruja-share
export REGION=us-central1
./server/infra/setup.sh
```

That script turns on the APIs, makes the private bucket with a lifecycle rule that deletes each share
after its year, makes Firestore in Native mode with a TTL on `uploadCounts.expireAt`, makes a service
account with the least power it needs, makes an Artifact Registry repository, and makes the Cloud Run
service. It also creates the Firestore indexes the service queries need, including the composite index
on `shares` with `dependsOn` array-contains and `expiresAt` ascending for `GET /s/<name>/dependants`.
Creation runs asynchronously; wait for that index to show `READY` before turning dependants on. It is safe
to run again.

It does **not** put any secret into a file. No service-account JSON key is made at any point.

### 3a. Firebase session access

Setup creates a project role with `firebaseauth.users.get` for revocation and linked-account
checks and `firebaseauth.users.update` to save Workspace claims. The latter also permits
changes to other user fields. Only the sharing runtime receives this binding. Keep the
deployer and runtime accounts separate. The operator needs permission to list, inspect and
create custom roles and to read and change the project IAM policy.

For an existing deployment, verify the project and runtime account in Cloud Run, then run
just this step from the repository root. Set `ACCOUNT` and `DEPLOYER` if you customized them.

```sh
PROJECT_ID=your-project-id ./server/infra/session-iam.sh
```

This leaves Cloud Run and Firestore rules unchanged. A rerun reuses the exact active GA role.
If the role differs, inspect its permissions and existing bindings before retrying. The script
leaves existing grants intact, including any that need separate remediation. Test the IAM step
offline with `bash server/infra/session-iam.test.sh`.

### 3b. Check the Firestore rules are deny-all

After `setup.sh` runs (or if you applied the rules by hand), open
Firestore → Rules in the Firebase console and confirm they say `allow read, write: if false;`
for every document (`server/firestore.rules`). From the moment the app carries the Firebase web
config, this file is the only thing that keeps a browser out of `shares/*`, including team
diagrams. A test that talks to the emulator can prove a client is refused; it cannot prove the
**deployed** rules are the same file.

### 4. Make the Firebase web app

In the Firebase console for the same GCP project: Authentication → Sign-in method → Google, and add the app's
domains (`app.sruja.ai`, `localhost`). Project settings → Your apps → Web app. Copy the public config into the GitHub
repository variables (and your local `.env` if you run the app here):

| Variable | Value |
| --- | --- |
| `VITE_FIREBASE_API_KEY` | `apiKey` |
| `VITE_FIREBASE_AUTH_DOMAIN` | `authDomain` |
| `VITE_FIREBASE_PROJECT_ID` | `projectId` |
| `GOOGLE_CLIENT_ID` | OAuth client id of Firebase's Google provider (not Drive) |

If you use a custom authentication domain, add it to Firebase Authentication’s authorized domains.
In [Google Auth Platform → Clients](https://console.cloud.google.com/auth/clients), open the web client
whose ID matches the Google provider in Firebase (`GOOGLE_CLIENT_ID`). Add the full callback
`https://<VITE_FIREBASE_AUTH_DOMAIN>/__/auth/handler` to **Authorized redirect URIs**.
For `auth.sruja.ai` the exact URI is `https://auth.sruja.ai/__/auth/handler`.
Configuring the separate Drive client or adding an authorized domain in Firebase alone does not register this callback.

Until these are set, Share shows only anonymous links: no sign-in, no team mode. After they are set, **check
Firestore → Rules** is still `allow read, write: if false` (step 3b): the web config is public and the rules are the
only thing keeping a browser out of `shares/*`.

Open **Share → My team** and sign in with a Google account. Check that you can create and reopen a
team link using a test diagram. Check the Cloud Run request status for `POST /me/session`
after sign-in. Expect 200. The invalid-token check in `server/scripts/smoke.ts` must still
return 401. Record only the status, never tokens or user details.

If Google returns `redirect_uri_mismatch`, compare the redirect URI in the
error details with the registered URI on the Firebase provider’s web client, including the scheme, host,
path and any trailing slash. Retry after the change takes effect.

### 5. Make the Turnstile widget

In [Cloudflare Turnstile](https://dash.cloudflare.com/?to=/:account/turnstile), add a widget for the
hostname `app.sruja.ai`. It gives a site key and a secret key. For anonymous snapshot uploads, the service
checks the Turnstile token before storing the snapshot. A publisher signed in with an accepted account
(Google, or a GitHub account the service has confirmed) can upload a snapshot without a Turnstile token.
Set the optional `TURNSTILE_HOSTNAME` to the
hostname of the page hosting the widget, for example `app.sruja.ai`, to refuse tokens made for another host.
It is compared exactly with the hostname Turnstile reports, not with the widget's parent domain. If the app
is served from more than one hostname (for example the GitHub Pages origin in `ALLOWED_ORIGINS`), leave
`TURNSTILE_HOSTNAME` unset. Cloudflare's test keys always report `example.com`; use real keys to exercise
hostname matching. The service gives each check five seconds to answer.

The production rate limiter checks anonymous uploads by client address. For signed-in snapshot
uploads it checks the user ID first, then the address. Either limit can stop the upload (HTTP 429).

### 6. Put the secret key in Secret Manager

```sh
echo -n 'the-turnstile-secret-key' | \
  gcloud secrets versions add turnstile-secret-key --data-file=- --project="$PROJECT_ID"
```

The site key is not secret. It goes into a GitHub repository variable in step 7. `setup.sh` also
makes `limiter-hash-key`, an HMAC key the rate limiter uses so a hashed IPv4 cannot be guessed;
it is generated in place and never printed.

### 7. Connect GitHub Actions to GCP (no stored keys)

Workload Identity Federation lets the GitHub workflow act as the service account without any JSON
key sitting in GitHub. Restrict the provider to the deployment workflow on `main`. Other workflows
can request identity tokens for their own services. If you rename the deployment workflow, update
the provider condition to match its new path.

```sh
export PROJECT_ID=sruja-share
export REGION=us-central1
export GH_ORG=sruja-ai
export GH_REPO=sruja
export SA=sruja-share@$PROJECT_ID.iam.gserviceaccount.com

gcloud iam workload-identity-pools create github \
  --location=global --project="$PROJECT_ID"

gcloud iam workload-identity-pools providers create-oidc github \
  --location=global --project="$PROJECT_ID" \
  --workload-identity-pool=github \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
  --attribute-condition="assertion.repository=='$GH_ORG/$GH_REPO' && assertion.ref=='refs/heads/main' && assertion.workflow_ref=='$GH_ORG/$GH_REPO/.github/workflows/deploy-share.yml@refs/heads/main'"

# Bind the pool to the *deployer* account. The runtime account must not be able to redeploy itself.
gcloud iam service-accounts add-iam-policy-binding "sruja-share-deployer@$PROJECT_ID.iam.gserviceaccount.com" \
  --project="$PROJECT_ID" \
  --role="roles/iam.workloadIdentityUser" \
  --member="principalSet://iam.googleapis.com/projects/$(gcloud projects describe $PROJECT_ID --format='value(projectNumber)')/locations/global/workloadIdentityPools/github/attribute.repository/$GH_ORG/$GH_REPO"
```

In the GitHub repository, under **Settings → Secrets and variables → Actions**, set:

| Kind | Name | Value |
| --- | --- | --- |
| Secret | `GCP_WORKLOAD_IDENTITY_PROVIDER` | `projects/<number>/locations/global/workloadIdentityPools/github/providers/github` |
| Secret | `GCP_DEPLOY_SERVICE_ACCOUNT` | `sruja-share-deployer@<project>.iam.gserviceaccount.com` (not the public service's account) |
| Secret | `GCP_RUNTIME_SERVICE_ACCOUNT` | `sruja-share@<project>.iam.gserviceaccount.com` |
| Variable | `GCP_PROJECT_ID` | the project id |
| Variable | `GCP_REGION` | `us-central1` (or the region you chose) |
| Variable | `GCP_SERVICE` | `sruja-share` |
| Variable | `GCP_ARTIFACT_REPO` | `sruja-share` |
| Variable | `ALLOWED_ORIGINS` | `https://app.sruja.ai\,https://sruja-ai.github.io` (the deploy step splits values on commas, so a comma in a value is written `\,`) |
| Variable | `TURNSTILE_SITE_KEY` | the site key from step 5 |
| Variable | `TURNSTILE_HOSTNAME` | optional; the page hosting the widget from step 5 (for example `app.sruja.ai`), matching the value passed to `setup.sh` |
| Variable | `GOOGLE_CLIENT_ID` | OAuth client id of Firebase's Google provider (for `POST /me/session`) |

`TURNSTILE_HOSTNAME` is optional, but if you set it, set it in both places: the deploy workflow applies
the GitHub variable on every deploy, so leaving it unset there clears the value used by `setup.sh` on the
next deploy.

Mind the two spellings of that value. The GitHub variable takes `\,` — but the `ALLOWED_ORIGINS`
environment variable handed to `setup.sh` from the shell takes a plain comma. An escaped comma there
would reach Cloud Run with its backslash, the origin would no longer match `https://app.sruja.ai`, and
every share from the site would be refused with 403 `origin`.

### 8. Put the service out, then tell the app

Push to `main` with a non-Markdown change under `server/` or a change to `src/io/shareProtocol.ts`.
For changes to the workflow itself or its deployment settings, run **Deploy share service** manually on `main`.
Editing documentation alone does not deploy the service.
It builds the image, pushes it to Artifact Registry, and deploys to Cloud Run.

The deploy job prints the service address, of the form
`https://sruja-share-xxxxx-uc.a.run.app`. After the first deploy, check the origins arrived whole:

```sh
gcloud run services describe sruja-share --region="$REGION" --project="$PROJECT_ID" \
  --format="value(spec.template.spec.containers[0].env)"
```

That should show two plain origins separated by one comma, with no backslash. The smoke script would
also catch it: a broken origin answers `origin` instead of `proof`. Then set, in the same GitHub settings:

| Kind | Name | Value |
| --- | --- | --- |
| Variable | `SHARE_SERVICE_URL` | that address |

The next build of the site hands it to the app as `VITE_SHARE_SERVICE`. Until it is set, the site has
no Share row: a link is offered only where there is a service to make it through. Setting the variable
does not build the site by itself — after setting it, start a new build of `main` (re-run the last
**Check** workflow run for `main` from the Actions tab), and its publish carries the address.

To check the service is alive:

```sh
curl https://sruja-share-xxxxx-uc.a.run.app/health      # ok
curl https://sruja-share-xxxxx-uc.a.run.app/config      # what it asks for and what it allows
```

### The Slack app, for private review notifications (optional)

Sruja maintains one [unlisted, distributed Slack app](https://docs.slack.dev/app-management/distribution/)
for invited companies. The pilot covers [private review messages](team-links.md#tell-a-reviewer-in-slack).
Channel webhooks are a separate setting. The admin approves the app under their own workspace policy.
Some organizations only allow Marketplace apps. Confirm eligibility before inviting anyone.
Review [Slack’s API terms](https://slack.com/terms-of-service/api) and obtain the required approval
before commercial distribution. An unlisted pilot has no Marketplace badge.

**Prepare offline.** From the repository root, set the public origin that forwards the two Slack routes and generate
the initial [manifest](https://docs.slack.dev/reference/app-manifest/) without event subscriptions.
The browser walkthrough uses simulated Slack responses.

```sh
export SLACK_CALLBACK_ORIGIN="https://connect.sruja.ai"
bun scripts/slack-manifest.mjs
bun scripts/smoke-slack-notify.mjs
```

**Operator setup.** Obtain an independent access review and maintainer approval before provisioning
credentials, changing settings or deploying. Use a development workspace controlled by Sruja.

1. Create **Sruja** from the initial manifest at [Slack apps](https://api.slack.com/apps).
   Check the bot scopes against the [permission table](../server/README.md#private-slack-notification-of-a-review).
   Keep user scopes, token rotation and organization-wide deployment off for this pilot.
2. Store the client secret, signing secret and an independent random 32-byte base64 key as separate
   secrets in Secret Manager. Grant the service identity access to these versions only. Bind the values
   to `SLACK_CLIENT_SECRET`, `SLACK_SIGNING_SECRET` and `SLACK_TOKEN_KEY`. Keep all three out of
   editor builds, public issues, manifests and logs. Retain the same encryption key across revisions.
   To replace it, disconnect and revoke the affected installations first.
3. Set `SLACK_APP_ID`, `SLACK_CLIENT_ID`, `SLACK_CALLBACK_ORIGIN`, and the editor’s `APP_ORIGIN`
   on the service. Both origins must be HTTPS without trailing slashes. Set `SLACK_PILOT_WORKSPACES`
   to verified pairs like `example.org=T0123456789`. Use the Google Workspace domain and the Slack
   team ID from `app.slack.com/client/T…/…`. Separate pairs with commas, one domain per team and
   one team per domain. Never infer membership from the Slack subdomain.
   For **self-service V1** (owner-only OAuth per link, same-domain assigned reviewers, link-only DMs,
   no `"Use workspace"` discovery, no `SLACK_PREVIEWS`, and no `SLACK_ACTIONS`), leave
   `SLACK_PILOT_WORKSPACES` unset and explicitly set `SLACK_ALL_WORKSPACES=true`. If
   `SLACK_PILOT_WORKSPACES` is present (even empty or invalid), the service fails closed and never
   falls through to self-service. Self-service stores versioned shared app/team credentials (`version: 2`,
   no `domain` in AAD); legacy pilot rows encrypted with a `domain` require explicit reconnect after
   switching (and a live legacy v1 row blocks self-service reconnect for up to 30 days until it expires,
   is uninstalled, or is deleted). Confirm Slack token equality on re-authorization in a sandbox before widening. Restrict Firestore to
   the service, enable TTL on `slackWorkspaces.expiresAt` and verify the policy is active.
   The [connector site](#give-the-connector-its-own-address) forwards `/slack/callback` and `/slack/events` to the share service.
   Use this public HTTPS origin for
   both Slack URLs. Check that the callback response is never cached and uses `no-referrer`.
   Exclude OAuth callback query strings from request logs and tracing, including any Hosting request logs. Keep `SLACK_NOTIFY=false`.
4. Deploy the service with those settings. With the pilot configured, the signed
   `POST /slack/events` endpoint is available even while sending is disabled.
   Run `bun scripts/slack-manifest.mjs --events` and update the app manifest. Confirm Slack verifies
   the URL and subscribes to `app_uninstalled` and `tokens_revoked`. Verify an unsigned request gets 401.
   This endpoint never sends a message. Test revocation before rollout.
5. In **Manage Distribution**, complete Slack’s checklist and choose **Activate Public Distribution**.
   Link to `https://sruja.ai/integrations/slack/` after the site is published. Start OAuth from the
   review card in the editor so the installation has one-time state bound to the signed-in owner.
   Never give an admin an OAuth URL copied from a different session.
6. With `REVIEW_WRITES=true`, enable `SLACK_NOTIFY=true`. Build the editor with
   `VITE_VERSION_REVIEW=1` and `VITE_SLACK_NOTIFY=1`. Verify a non-invited account sees no control.
   In the invited workspace, use a synthetic diagram and two full members with matching work emails.
   If admin approval takes time, restart **Connect Slack** after approval. The owner's state lasts
   ten minutes. The Slack user finishing OAuth must be the Sruja link owner. If only admins can
   install, have an invited admin connect a synthetic team link they own first. Other owners then
   choose **Use workspace**.
7. Verify **Notify in Slack** sends one private version card without a diagram image. Publish version 2 and
   open the first message to confirm it still selects version 1. Have a second owner choose
   **Use workspace** on a different link. Confirm no OAuth prompt and no message on connection.
   Test disconnect, denied access, uninstall, and fresh opt-in after reinstall.

#### Private Slack diagram previews

Keep `SLACK_PREVIEWS` unset by default. This server flag applies to all invited pilot workspaces.
The editor only offers the unchecked box when the service reports a capable installation.
Each send needs a fresh selection. Slack can retain the visible block and group names, icons,
connections and labels. Google Chat never receives the PNG or GIF.
The second unchecked option replaces the PNG with an animated 480 × 270 GIF. The simplified
view shows up to 12 blocks and 24 connections, omitting groups, notes and edge captions.
Self-loops and links to groups fall back to the standard link. Motion illustrates direction
without measuring traffic. The 3D link opens the same authenticated version. Test with
`SMOKE_ORBIT=1 bun scripts/smoke-slack-notify.mjs` before rollout.

1. Obtain separate approval from the maintainer and workspace admin for file uploads, retention and reinstallation.
   Review the output of `bun scripts/slack-manifest.mjs --events --actions --previews` with the existing
   HTTPS callback origin set. Omit `--actions` if actions are off. The only additional bot scope is
   [files:write](https://docs.slack.dev/reference/scopes/files.write/), which permits file management.
   No file read or public sharing scope is needed.
2. Only after approval, update the Slack app and enable `SLACK_PREVIEWS=true` on the service.
   Existing grants stay link-only. A link disconnect does not replace the workspace grant.
   Arrange an approved reinstall after expiration or verified revocation and reconnect each affected link.
3. In an approved test workspace, use a synthetic diagram and a consenting reviewer.
   Check a default send and an opted-in send on separate assignments. Confirm a single DM, visible PNG or GIF,
   pinned link after republishing, and unchanged review actions on desktop and mobile.
   Verify visibility from the recipient account and isolation from other members before wider rollout.
   Keep upload URLs, file contents and tokens out of logs.
4. For rollback, disable the flag. Confirm new sends are link-only. Separately remove the extra scope
   and revoke and reinstall the app with the original scopes to withdraw the permission.
   Slack retention rules apply to files already uploaded, even after access removal or a failed DM.
   Review unshared files with the workspace admin. Sruja does not delete Slack copies.

The service [requests a single-use upload URL](https://docs.slack.dev/reference/methods/files.getUploadURLExternal/),
posts raw PNG bytes and [completes the file privately](https://docs.slack.dev/reference/methods/files.completeUploadExternal/)
without specifying a channel. The card uses a [Slack file ID](https://docs.slack.dev/reference/block-kit/composition-objects/slack-file-object/).
Each process allows two previews in flight. A preview is drawn in the same worker child as a card, under
the same time and memory limits, so the service never carries the rasteriser, and a preview that runs out of
either becomes a link-only card. The animated GIF draws twelve frames at 480 pixels — one palette, the same
2.4-second period the first cut drew at twenty-four frames and 640 — inside those same limits: about 145 MiB
beside 188 MiB for the largest static picture on macOS arm64, Node 26, a 48 MiB heap, each in well under the
time limit. Before enabling, measure both preview kinds in the deployed image as for a card below, with the
`slack preview: largest` and `slack preview: animated: largest` cases beside a card draw, and set
`CARD_MEMORY` to the cap to confirm it stops an over-limit child of either kind. Enable only if the whole
container stays below the limit with about 30 MiB to spare, the headroom the card measurement is held to,
with no restart; where a preview exceeds its allowance it becomes a link-only card.
A busy renderer, missing layout, excessive dimensions, upload errors or rejected image blocks can yield a link-only card.
After an uncertain message response, check Slack before retrying. The assignment remains claimed.

**Optional review actions.** Deploy the connector rewrite and service first. Keep `SLACK_ACTIONS` off until the pilot has approval for interactive reviews. Generate the manifest with `bun scripts/slack-manifest.mjs --events --actions` and check that **Interactivity & Shortcuts** points to `https://connect.sruja.ai/slack/interactions`. Preserve event subscriptions and the three existing scopes. Keep request bodies out of logs. Set `SLACK_ACTIONS=true` on the service and verify an unsigned form POST gets 401. Test a new synthetic assignment with a consenting reviewer. Confirm the first click asks them to opt in, a comment leaves the review pending, and a decision applies to the pinned version. Measure the [Slack acknowledgement deadline](https://docs.slack.dev/interactivity/handling-user-interaction/) including cold starts. Check Sruja before retrying a timeout. Old messages stay unchanged.

Set `SLACK_ACTIONS=false` to stop interactions and send link-only cards. This preserves saved decisions and comments. To invalidate outstanding permissions before reactivating, wait 24 hours or disconnect the affected links.

**Verify retention and callback logging before activation.** Check every log sink that routes Cloud Run
requests, including any organization exports. The following example adds a narrow exclusion for OAuth
callback requests to the default sink. Inspect existing exclusions first and skip it if already covered.
Do not log the callback query in application logs, load balancers or trace exporters. Use a synthetic
callback with no OAuth code to confirm the exclusion while an ordinary health request still appears.

```sh
gcloud firestore fields ttls update expiresAt --collection-group=slackWorkspaces --enable-ttl --project "$PROJECT_ID"
gcloud firestore fields ttls list --project "$PROJECT_ID" --filter="name:slackWorkspaces"
gcloud logging sinks list --project "$PROJECT_ID"
gcloud logging sinks describe _Default --project "$PROJECT_ID" --format='yaml(exclusions)'
gcloud logging sinks update _Default --project "$PROJECT_ID" \
  --add-exclusion='name=sruja-slack-oauth,filter=resource.type="cloud_run_revision" AND resource.labels.service_name="sruja-share" AND httpRequest.requestUrl=~"^https?://[^/]+/slack/callback[?]"'
```

**Code rollback.** Before rolling back to a release without workspace isolation, route traffic only
to a revision where Slack is off. Verify the destination revision has no Slack credentials and
`SLACK_NOTIFY` is absent or false. Earlier code can otherwise accept installations outside the pilot
and save tokens on links. Keep the signed event handler available until revocation is verified or
revoke and remove the workspace credentials before retiring it. Never restore grants from backups.

**Stop the pilot.** Disable sends with `SLACK_NOTIFY=false`. Leave the event endpoint and invitation
mapping in place while the workspace admin removes the app. Verify the encrypted token is gone,
then remove the configuration, secret bindings and editor switch. If the event never arrives,
verify revocation in Slack and remove the corresponding workspace document before decommissioning.
A token expires for Sruja use after 30 days even if Firestore cleanup is delayed. Expiration
does not remove the app from Slack. Exclude expired and revoked grants from any backup restore.

### 9. Optional: map a custom domain

The live app origin is `https://app.sruja.ai` (Firebase Hosting, [app-hosting.md](app-hosting.md)); `sruja-ai.github.io/sruja/` redirects there. Map a custom domain to the Cloud Run service in the Cloud Run console if you want a `share.` name; otherwise use the `run.app` address for `SHARE_SERVICE_URL`.

## After it is out

Run the checks that repeat every protection from [the security review](security/share-links.md):

```sh
cd server
SHARE_SERVICE=https://sruja-share-xxxxx-uc.a.run.app BUCKET=sruja-shares-<project> bun run smoke
```

That script covers `/health`, `/config`, the origin allow-list, the proof of a person, the size cap,
the rate limit against a spoofed `X-Forwarded-For`, and that the bucket cannot be read without
credentials — and, since 15 December, the shapes of the team paths that need no account: a team id, its
head and its history all say `none` to someone with no sign-in, and a bad token is refused. The team
checks that need a signed-in person are listed at the end of the script's output.

## Restore team links from a backup

`setup.sh` turns on delete protection and one Firestore backup a day, kept for seven days. Work done since the last backup
is not in it. Encrypted link copies are in Cloud Storage, not in these backups. Restoring needs a maintainer's yes.

1. Find a backup from before the mistake:
   `gcloud firestore backups list --project="$PROJECT_ID" --format="table(name,snapshotTime,state)"`
2. Restore it into a new database. The live one is not touched:
   `gcloud firestore databases restore --source-backup=<backup name> --destination-database=restored --project="$PROJECT_ID"`
3. **Set the expiry rules again on the new database.** A backup does not hold them, so expired links would stay. Run the
   `fields ttls update` commands of `setup.sh` with `--database=restored`.
4. Check that the new database refuses browser access, as `server/firestore.rules` does for the live one.
5. Compare a few links with what is expected. Do not bring back links that their owner stopped after the backup was made.
6. Copy the missing documents into the live database. The service reads `(default)` only.
7. Delete the restored database when you are done. It holds the same private diagrams.

## When the owner of a team link has left

An owner can hand a link over while they still have their account. When they cannot, an operator can move it. A reader
cannot claim a link, and an address in the right Workspace is not enough.

1. Get the request from an administrator of the link’s Workspace, and check that they are one through a channel you
   already trust. A message from a colleague of the owner is not enough.
2. Ask the new owner to sign in once under **Share → My team**, so that their account has its Workspace.
3. With your own Google credentials for the project, look at what would happen, then do it:

   ```sh
   cd server
   gcloud auth application-default login
   GOOGLE_CLOUD_PROJECT=<project> bun scripts/move-team-link.ts <link id> <email>
   GOOGLE_CLOUD_PROJECT=<project> bun scripts/move-team-link.ts <link id> <email> --confirm <code the first run shows>
   ```

The script refuses an account from another Workspace, one that has changed its Google account since it last signed in, a disabled account, an address that is not verified and a link that has expired.
It also refuses a code from before the link got another owner. The link keeps its
id, history, listing, watchers and channels, and its list of changes says that an operator moved it. Tell the new owner
to check the publishers and chat channels.

- **The owner’s account is deleted or suspended:** the link keeps working for its readers and publishers until it expires.
  Nobody can manage it until an operator moves it.
- **The link is about to expire:** a publisher renews it by publishing a version. An expired link cannot be
  moved. Publish the diagram as a new link instead.

## What the deploy workflow needs

| What | Where it is set | Name |
| --- | --- | --- |
| The project | repository → Settings → Actions → Variables | `GCP_PROJECT_ID` |
| The region | the same | `GCP_REGION` |
| The Cloud Run service | the same | `GCP_SERVICE` |
| The Artifact Registry repository | the same | `GCP_ARTIFACT_REPO` |
| The Turnstile site key | the same | `TURNSTILE_SITE_KEY` |
| The Turnstile page hostname (optional) | the same | `TURNSTILE_HOSTNAME` (must match the value passed to `setup.sh`) |
| Where the app looks for the service | the same | `SHARE_SERVICE_URL` |
| The Workload Identity provider | repository → Settings → Actions → Secrets | `GCP_WORKLOAD_IDENTITY_PROVIDER` |
| The deployer service account | the same | `GCP_DEPLOY_SERVICE_ACCOUNT` |
| The runtime service account | the same | `GCP_RUNTIME_SERVICE_ACCOUNT` |
| The Turnstile secret key | Secret Manager, not GitHub | `turnstile-secret-key` |
| The limiter HMAC key | Secret Manager, not GitHub | `limiter-hash-key` |

## What it costs

Nothing at the scale this is meant for. Cloud Run scales to zero when idle and is capped at five
instances. A diagram of forty blocks is a share of 15 kB. The bucket holds those shares and nothing
else, and the lifecycle rule takes each one away after its year.

## Public showcase pages (`SHOWCASE`)

Public pages (`GET /d/<id>`, `GET /d/<id>/card.png`), publish/withdraw/copy/opened/report/author-list endpoints, and emergency moderation controls stay off until `SHOWCASE=true`. Do not enable the flag until the `firebase.json` hosting rewrite (#1500), the composite index below, and an independent access and deletion review are complete.

1. Keep `server/firestore.rules` deny-all (`allow read, write: if false;`). The service alone reads and writes `showcasePages`, `showcaseAccounts`, `showcaseReports`, and `showcaseModerationLog`.
2. Ensure the composite index on `showcaseReports` (`status ASC`, `createdAt DESC`, collection scope) is `READY` before enabling `SHOWCASE`. `server/infra/setup.sh` creates it automatically; without it, `GET /me/moderation/reports` returns 503.
3. Configure the runtime environment variables:
   - `SHOWCASE=true` (omit or set `false` to disable all public and moderation routes immediately; off answers 404).
   - `SHOWCASE_MODERATORS=<uid1>,<uid2>` (comma-separated Firebase UIDs authorized to hide/show pages, suspend/restore accounts, and read `GET /me/moderation/reports`). When setting multiple UIDs via `gcloud`, use the `^;^` separator so commas stay intact:
     `gcloud run services update sruja-share --region="$REGION" --project="$PROJECT_ID" --update-env-vars="^;^SHOWCASE_MODERATORS=<uid1>,<uid2>"`
   - `SHOWCASE_MAX_CONCURRENT_READS=32` (optional; per-instance cap on concurrent public reads. Over the bound returns `503` with `Retry-After: 5` while sealed uploads and team publishes continue normally).
4. Create a log-based metric and alert policy on Cloud Run for the `showcase read bound reached` warning message, scoped to `resource.labels.service_name="sruja-share"`, with notification channels attached before enabling traffic.
5. Note the retention difference between `hide` and `withdraw`: `hide` sets `state: 'hidden'` and retains `payload/current` and `card/current` so `POST /showcase/pages/<id>/show` can restore the page, whereas `withdraw` permanently removes both sub-documents and scrubs `title` and `authorName` to `""` in one transaction (ownership, state, dates, counters, and moderation log remain as needed).
6. Public pages load zero scripts and zero analytics trackers (`script-src 'none'; connect-src 'none'`, `Referrer-Policy: no-referrer`). Stored inline SVGs carry `svgVersion` so renderer updates automatically re-render from the authoritative validated JSON payload.
7. Remember the GitHub sign-in distinction: `#1549` skips Turnstile for confirmed GitHub sign-ins on *sealed* links, while `#1495` keeps Turnstile required for GitHub sign-ins when publishing a *public page*. `POST /showcase/pages` requires explicit `{ diagram, creditConfirmed: true, creditName? }` confirmation (never inferred from email).

### Rehearse the website publish with the `/d/**` rule (#1491)

Before #1500, use **Rehearse hosting** on a preview channel. The job rejects the reserved `live` channel
and uses only `hosting:channel:deploy`, which cannot publish to either live site. The two builds and
temporary config stay together under `$RUNNER_TEMP`. Firebase Auth domain sync is disabled.

For this unpinned rewrite, Firebase CLI 15.1.0 makes no Cloud Run API call at deploy time.
The first trusted run may pass. Grant nothing in advance.
[Hosting forwards requests to Cloud Run](https://firebase.google.com/docs/hosting/cloud-run)
using unauthenticated invocation. The share service already allows this, so it needs no
Hosting service-agent binding.

1. The production trust condition rejects manual runs. As a maintainer, set the project ID and update
   the `github-app` provider by hand to allow this workflow as well as the existing push job.

   ```sh
   export PROJECT_ID=your-project
   export REPO=sruja-ai/sruja

   gcloud iam workload-identity-pools providers update-oidc github \
     --location=global --project="$PROJECT_ID" --workload-identity-pool=github-app \
     --attribute-condition="assertion.repository=='$REPO' && assertion.ref=='refs/heads/main' && has(assertion.environment) && assertion.environment=='app-hosting' && ((assertion.workflow_ref=='$REPO/.github/workflows/ci.yml@refs/heads/main' && assertion.event_name=='push') || (assertion.workflow_ref=='$REPO/.github/workflows/rehearse-hosting.yml@refs/heads/main' && assertion.event_name=='workflow_dispatch'))"
   ```

2. Dispatch **Rehearse hosting** on `main` with `with_rule` on only after Check has published the main tip.
   The latest successful Check push must match the dispatched commit and have an unexpired
   `site` artifact. Both `publish-sites` and its **Publish the app and the home page** step must
   succeed, since a stale retry can skip publication. If Check for the main tip fails for an
   unrelated reason, the gate fails closed by design. Wait for the next green Check or rerun it.
   Keep `SHOWCASE` off during rehearsal. With it on, page OPTIONS returns 204 and verification fails.
3. With no verified denial, record **none observed** and grant nothing. If both sites publish
   and verification passes, go to step 5. Otherwise keep the following evidence privately.

   - If deployment fails, keep the exact blocking CLI error naming the permission and resource.
     Confirm the run used the publisher identity. Ignore debug-only errors and optional list
     denials that the CLI tolerates during backend discovery.
   - If deployment succeeds but the `/d/**` probes fail, save each probe's status,
     content type and verifier failure reason from the job log. The verifier does not print
     response bodies. Only if the body matters, fetch the preview probe URL by hand and keep
     a sanitized excerpt. Check routing and `SHOWCASE` first. For an invocation denial, investigate the
     unauthenticated caller and `run.routes.invoke` on `sruja-share`. A probe failure alone
     cannot establish that the publisher lacked `run.services.get`. Stop and investigate
     any unresolved failure before continuing.

   Optional corroboration for `run.services.get` is available only if the project had
   [Cloud Run Data Access logging](https://docs.cloud.google.com/run/docs/audit-logging)
   enabled for `ADMIN_READ` at run time. This is off by default. The maintainer decides
   whether to enable it after considering retention and cost. An empty result is inconclusive.
   Substitute the publisher account and UTC run window and keep the output private.

   ```sh
   PUBLISHER='<publisher-service-account-email>'
   START='<run-start-RFC3339>'
   END='<run-end-RFC3339>'
   gcloud logging read "timestamp>=\"$START\" AND timestamp<=\"$END\" AND
     protoPayload.authenticationInfo.principalEmail=\"$PUBLISHER\" AND
     protoPayload.status.code=7" --project="$PROJECT_ID" \
     --format='json(timestamp,protoPayload.resourceName,protoPayload.authorizationInfo)'
   ```

4. Proceed only if the blocking denial identifies `sruja-app-publisher` and denies
   `run.services.get` on `sruja-share` in `asia-south1` in this project. For any other denial
   or uncertainty, stop and reassess. With maintainer approval, create a new single-permission
   role and bind it only on that service.

   ```sh
   PUBLISHER='<publisher-service-account-email>'
   ROLE_ID='<newCustomRoleId>'
   gcloud iam roles create "$ROLE_ID" --project="$PROJECT_ID" \
     --title='Read Hosting rewrite target' --permissions=run.services.get --stage=GA &&
     gcloud run services add-iam-policy-binding sruja-share \
       --project="$PROJECT_ID" --region=asia-south1 \
       --member="serviceAccount:$PUBLISHER" --role="projects/$PROJECT_ID/roles/$ROLE_ID"
   ```

   The narrowest predefined Cloud Run alternative,
   [`roles/run.viewer`](https://docs.cloud.google.com/run/docs/reference/iam/roles),
   also exposes IAM policy, revision and tag information within scope. After propagation,
   rerun with the rule on. Record the confirmed permission and role names if granted.
5. After a passing run, use the same channel. Every dispatch takes the current `main` tip.
   If it moves between runs, establish a passing baseline on the new tip and restart the
   off/on/repeat sequence. Turn `with_rule` off to prove removal,
   then on to prove reintroduction. Run once more with the rule still on and unchanged to prove
   the website can publish again with the rule present. Require both releases and verification
   to pass each time. Add the passing run link and the result above in a follow-up docs commit.
   Never record credentials.
6. Check the table from `scripts/verify-hosting-preview.mjs`. Marketing responses must match
   `https://sruja.ai` in status, content type, redirect path and body bytes, including 404s.
   The job also compares the three configured security headers on `/` and `/home.css`.
   With the rule off, the diagram page GET must match live too.
   With the rule on and `SHOWCASE` off, `OPTIONS /d/<id>` and `GET /d/<id>/card.png` must return
   404 JSON `{"error":"unknown"}`. A browser GET of the page must return the service's neutral
   HTML 404 with `noindex`, distinct from the marketing 404. Any mismatch fails the job.
   The channels and their URLs expire automatically.

Once #1491 and #1500 are finished, narrow the `github-app` condition back to the production-only expression in [`docs/app-hosting.md`](app-hosting.md).

```sh
gcloud iam workload-identity-pools providers update-oidc github \
  --location=global --project="$PROJECT_ID" --workload-identity-pool=github-app \
  --attribute-condition="assertion.repository=='sruja-ai/sruja' && assertion.ref=='refs/heads/main' && assertion.workflow_ref=='sruja-ai/sruja/.github/workflows/ci.yml@refs/heads/main' && assertion.event_name=='push' && has(assertion.environment) && assertion.environment=='app-hosting'"
```

#### Record

On 2 January 2027 we used channel `rehearse-d-rule`, which expires automatically.

- On `62d570a6`, pre-flight run `53292256406` stopped at Google sign-in under production trust
  as expected with “The given credential is rejected by the attribute condition”.
- On the same commit, the first trusted run with the rule on (`53294530602`) failed at finalize with
  `403, Permission 'run.services.get' denied on resource 'namespaces/<projectNumber>/services/sruja-share' (or resource may not exist)`.
  Firebase Hosting checks the deployer's access to the rewrite target at finalize. The CLI makes
  no Cloud Run call for an unpinned rewrite.
- The app publisher received the project custom role `hostingRewriteReader` containing only
  `run.services.get`, bound only on `sruja-share` in `asia-south1`. No project-level role changed.
- All passing runs used main tip `2776ec26`. [Run 53295816898](https://github.com/sruja-ai/sruja/actions/runs/53295816898)
  passed 18/18 after the grant. All 15 marketing paths matched live byte for byte, including
  `/terms.html`, `/privacy.html`, the 404 body and the `/features` to `/features/` redirect.
  `GET /d/<id>` returned the service's neutral HTML 404. `OPTIONS /d/<id>` and
  `GET /d/<id>/card.png` returned JSON `{"error":"unknown"}`.
- Reverting only the rule passed 16/16 in `53295921890`. `GET /d/<id>` matched the live marketing 404.
  Restoring the rule passed 18/18 in `53296009087`. Publishing again with the rule unchanged
  passed 18/18 in `53296083571`.
- We restored the production trust condition the same day and verified it byte for byte.

Keep the grant for regular publishing once #1500 adds `/d/**` to root `firebase.json`, because
`publish-sites` will also fail at finalize without `run.services.get` on `sruja-share`.

## Card drawing image and measurements

The container copies `server/fonts/NotoSans-Regular.ttf`, its SIL OFL 1.1 licence (`OFL.txt`) and
checksums (`sha256.txt`) alongside the service, along with the shared modules under `src/model`,
`src/packs`, `src/rules`, `src/canvas/bandLabels.ts` and the listed `src/io/` files. No network
calls, system fonts or files outside the image are used when drawing a card. The rasteriser
(`@resvg/resvg-js`) is loaded only inside the short-lived worker child process
(`server/src/card/worker.ts`), for a card and for an opt-in Slack preview alike: never when the HTTP
service starts, and never in the service itself. The service runs on Bun. The isolated renderer uses
Node 26 so V8 enforces its per-process heap limit. The image smoke test draws a stock card and a Slack
preview through the same drawer under the 256 MiB container limit.

`server/src/card/measure.ts` is left out of the image. To re-measure time and peak RSS inside the
built container at the service's 256 MiB limit, for every card case and for the
`slack preview: largest` case alike:

```sh
docker build -f server/Dockerfile -t sruja-share-card .
cd server && bun src/card/measure.ts prepare > /tmp/card-requests.jsonl && cd ..
mkdir -p "$HOME/card-out"
docker run --rm -i --memory=256m -e CARD_OUT=/out \
  -v "$HOME/card-out:/out" \
  -v "$PWD/server/src/card/measure.ts:/app/server/src/card/measure.ts:ro" \
  -v "$PWD/src/io/publicDiagram.ts:/app/src/io/publicDiagram.ts:ro" \
  sruja-share-card bun src/card/measure.ts < /tmp/card-requests.jsonl
```

Set `-e CARD_MEMORY=<bytes>` below the measured peak to verify that the memory limit kills the
worker and falls back to the stock or brand-only PNG while the parent stays up.

## If the address or the pages change

`ALLOWED_ORIGINS` names the pages that may use the service from a browser. A page on another address
is answered, but a browser on it is not told it may read the answer, and may not write. Change it with
the `ALLOWED_ORIGINS` variable the deploy workflow passes to Cloud Run, or with:

```sh
gcloud run services update sruja-share --region="$REGION" --project="$PROJECT_ID" \
  --update-env-vars="^;^ALLOWED_ORIGINS=https://app.sruja.ai,https://sruja-ai.github.io"
```

The `^;^` makes `;` the separator between settings, so the comma in the value stays in it.

## Give the connector its own address

AI clients connect to `https://connect.sruja.ai/mcp`. The dedicated Firebase Hosting site in `server/infra/connect-hosting/firebase.json` forwards the client endpoint, authorization, registration, token exchange and three OAuth discovery paths to the share service in `asia-south1`. The editor calls the service directly for consent, temporary sessions and sharing. Keep the issuer independent of incoming Host headers.

Deploy this site separately from the website. For a fresh project, create a Hosting site first and replace the site ID, service ID and region with your own.

```sh
cd server/infra/connect-hosting
firebase deploy --only hosting --project "$PROJECT_ID"
```

1. Configure the custom domain on the Hosting site and wait for DNS and the HTTPS certificate. Check that `/mcp` returns 401 without a token and the discovery endpoints return JSON. Check that `/mcp/approve` and `/s/` are not forwarded.
2. A server change on main automatically deploys the service using the repository variable `MCP_ORIGIN`. Keep the current issuer until the new hostname is ready. Coordinate a publishing window and set the variable to `https://connect.sruja.ai` without a trailing slash. Deploy the service and publish the editor with that variable. New approvals can fail while they disagree. A manual **Check** alone does not publish.
3. Verify `https://connect.sruja.ai/.well-known/oauth-protected-resource/mcp` names `https://connect.sruja.ai/mcp` and the authorization server metadata names the same issuer. Check [Connect your AI assistant](https://app.sruja.ai/?mcp=1#setup) and reconnect any clients configured with the former address.

The old `sruja-mcp` site under `server/infra/mcp-hosting` is retained for rollback. To roll back, restore the earlier issuer, the matching server code and the editor build together. A token for one audience does not grant access to another. Do not redirect token requests between hosts.

Hosting can share a proxy address across users. The callback limits well-formed requests to 20 per link per minute on each service instance. Keep MCP tool limits per account.

## Workspace connector policy

Hosted MCP starts with Workspace diagrams disabled. Verify the administrator through a trusted Workspace contact and confirm their Firebase UID and Google Workspace domain independently. Using privileged server access, create the Firestore document `mcpPolicies/<domain>` with `admins` set to an array of verified Firebase UID strings. Use the bare domain from the verified Google hosted-domain claim. Keep this collection inaccessible to client writes. To change administrators, update only the array and preserve existing settings.

Have an administrator sign in again at [MCP connections](https://app.sruja.ai/?mcp=1), review the [access modes](remote-mcp.md#who-controls-access) and confirm a policy. The server derives the domain from authentication and checks the current revision before saving. Every save rotates the policy generation. To suspend access, save **Off**. Removing an administrator alone leaves the current policy in force. Test with a separate reader account before enabling broad access.

## Self-host the connector

Run the editor and share service under your organization's control. This uses the existing Firebase, Firestore and Cloud Storage deployment above. It requires those services even when an assistant runs a local model. For filesystem-only use, choose [local stdio](coding-agents.md) instead.

1. Provision a dedicated project following this guide. Use its own storage bucket, OAuth client, secrets, database and TTL policies, including `waiting.expiresAt`. Keep the request limiter and edge protection enabled. Restrict access to the project's records and logs. The operator can read hosted drafts and team publications.
2. Serve the API and editor at HTTPS origins. For example, configure the share service with the following environment, in addition to the existing `BUCKET`, `GOOGLE_CLIENT_ID` and `LIMIT_HASH_KEY` settings. Do not include paths or trailing slashes.

   ```dotenv
   MCP_ORIGIN=https://share.example.org
   APP_ORIGIN=https://design.example.org
   ALLOWED_ORIGINS=https://design.example.org
   ```

   Set these values on the running service. If using the repository deployment workflow, supply `APP_ORIGIN` as well as the share-service URL and allowed origins. Omitting the editor setting defaults to the public Sruja editor. An invalid or unlisted editor disables MCP requests. The editor host must be authorized by Firebase. To allow temporary sessions, configure Turnstile for that host and provision its site and secret keys on the server.
3. Build the web app with `VITE_SHARE_SERVICE=https://share.example.org` and the matching Firebase project's `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_PROJECT_ID` and `VITE_FIREBASE_AUTH_DOMAIN`. Serve the resulting `dist` at the editor origin. When adapting firebase.json, change the hosting site and replace the production auth frame and collaboration WebSocket hosts in the content security policy. Review optional analytics and external services before enabling them.
4. Check `https://share.example.org/.well-known/oauth-protected-resource/mcp` for the exact resource `https://share.example.org/mcp`. At `https://design.example.org/?mcp=1#setup`, select **Self-hosted** and supply that resource. The setup field only generates client configuration. It never switches the running editor to another backend.
5. With sample data, confirm that browser authorization and both signed-in and enabled temporary preview links stay on the chosen editor. Check that a second account cannot open the draft. Enable Workspace access separately using the preceding policy instructions.

## Google Chat review pilot

Google Chat reviews default off. Use one Google Workspace add-on and one connector across organizations. For customers outside the developer organization, complete [Marketplace publication and review](https://developers.google.com/workspace/marketplace/how-to-publish). Each customer's Workspace policies determine whether an administrator must approve installation. Reviewers need a private conversation with the app. No customer-specific cloud project or callback is required.

The service derives the Workspace from the stored team link. The sender and reviewer must belong to that verified Workspace. External readers can still use Sruja when invited. A publisher cannot approve their own request.

The publication webhook cannot receive review actions. Keep it separate. A publisher chooses Google Chat, Slack or both on a saved review, then sends to an assigned reviewer. Each provider reports its own status. A missing Chat conversation or account leaves the review in Sruja and does not prevent a Slack delivery.

See [Marketplace submission](google-chat-marketplace.md) for the listing and release checks. Route installation, removal, message, app command and button events to the same verified HTTP endpoint. Register `/help` as slash command ID 1 without a dialog. Verify the welcome, help and fallback replies with the approved testers before expanding visibility.

Reviewers can send `stop` or `start` in the app DM. Firestore stores the last explicit choice and event timestamp at `chatOptOuts/{numeric Google subject}` to reject older retries. Removing the app leaves this preference intact. A card claimed before a pause may still arrive. For verified deletion requests remove the corresponding preference document. Slow card actions can send a generic progress message in the verified DM before confirmation.

### Before enabling

1. Obtain access review and pilot approval. Restrict the Chat app to the approved Workspace participants. Configure a [Google Workspace add-on for Chat](https://developers.google.com/workspace/chat/convert) with direct messages and HTTP endpoints. Card buttons call the connector URL with the action and target in `commonEventObject.parameters`. The handler expects `chat.buttonClickedPayload` and returns a Chat create-message action. Participants must sign in to Sruja with their work Google account and install the app so a private conversation exists.
2. Deploy the connector hosting configuration and verify that only the exact `/chat/interactions` path under `/chat` reaches the share service. Preserve the Authorization header, disable caching and exclude bodies and tokens from logs. Use `https://connect.sruja.ai/chat/interactions` as the endpoint and HTTP URL audience. Check that the [verified caller](https://developers.google.com/workspace/chat/verify-requests-from-chat) is the project-specific service account shown in Chat configuration. Reject a wrong audience or caller.
3. Enable the Chat API in the app project. Verify that application default credentials for the runtime can obtain an app token scoped to `https://www.googleapis.com/auth/chat.bot` for that project. Check [direct message lookup](https://developers.google.com/workspace/chat/api/reference/rest/v1/spaces/findDirectMessage) with a consenting test account. Verify that its Google subject matches the Chat user resource. Stop if the runtime cannot mint that scoped token or if the app uses another event format. Do not broaden access or fall back to a space.
4. The service needs Firebase Google sign-in, review writes, `CHAT_DOMAIN` set to one approved lowercase Workspace domain, and `CHAT_PROJECT_NUMBER` set to the numeric app project number. Only after the preceding checks set `CHAT_REVIEWS=true`. The editor uses the capability returned by the review service. Keep the existing Slack setup for combined delivery.

For general availability after Marketplace approval, remove `CHAT_DOMAIN` and explicitly set `CHAT_ALL_WORKSPACES=true`. A configured `CHAT_DOMAIN` always takes precedence. With neither setting, Chat stays off. Check separate synthetic reviews in two Workspaces and confirm that a reviewer from one cannot receive or act on the other's cards.

### Acceptance and rollback

Use a synthetic diagram. Confirm only the recipient sees the version link. Open it after republishing and check the original version. Enable actions for that version in Sruja, comment, then decide. Verify a stale Slack submission cannot add a second decision. Repeat with revoked access and a second account. Measure cold-start latency and verify the provider receives acknowledgements. After a timeout check Sruja before retrying. An unconfirmed post holds the assignment claim to avoid a duplicate.

Google processes the card and any submitted text. The card omits drawing content, title, notes and addresses. The review stores private delivery identifiers, the assignment generation, the access revision and a grant lasting at most 24 hours. Comments are visible to readers of the link. A decision closes card actions. Access changes invalidate existing permissions. Reviewers who still have access can reopen the version and enable the same card again. Verify that adding another reader requires fresh consent and sends no extra DM. Disabling `CHAT_REVIEWS` stops new deliveries and callbacks. Already delivered links remain subject to Sruja access checks. Leave the feature disabled until outstanding grants expire before restarting after an incident.
