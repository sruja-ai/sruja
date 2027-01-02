# The share service

Sruja runs one share service on Cloud Run. What it stores and who can open a diagram depend on the option
chosen in the [share sheet](../src/panels/ShareSheet.tsx).

| Share option | Who can open it | What the service stores |
| --- | --- | --- |
| **Anyone with the link** | Anyone with the complete link, without signing in | The browser encrypts a snapshot before sending it to a private Cloud Storage bucket. The decryption key stays in the link. The service cannot read the diagram. |
| **My team** | The owner’s Workspace or named people in it | The service can read the diagram. It keeps versions in Firestore so teammates can review changes and watch for updates. |

Both modes use `/s/<name>`. [The request handler](src/service.ts) routes requests to the
[snapshot](src/routes/share.ts) or [team](src/routes/team.ts) handlers. The browser and service share
[protocol constants](../src/io/shareProtocol.ts). Firestore also tracks upload rates.

## Restricted drawing links

The separate `/restricted` routes are off by default. Only enable `RESTRICTED_LINKS=true`
after an independent access review, with Google sign-in configured and a TTL policy on
`restrictedLinks.expiresAt` in the default Firestore database. Check the deny-all browser
rules before enabling. Disabling the flag hides the capability and rejects reads and writes.
Older services cannot open these links through their team or encrypted snapshot routes.

The service keeps the latest PNG, owner, Workspace domain and named grants in
`restrictedLinks`. The request including base64 must fit in 512 KiB. A viewer signs in with the
invited Google address and the first open binds the address to the account UID. Each read
checks access and expiry, even before TTL removes an expired document. Stopping a link
deletes its document. A permanent `restrictedIds` marker holds only the random link ID
and a boolean to prevent URL reuse. A `restrictedQuotas` document keyed by a hash of
the owner UID holds the latest creation time to serialize concurrent quota checks.

## Public showcase pages (`SHOWCASE`)

Off by default. While `SHOWCASE` is unset or not `true`, every public page, publish, withdraw, copy, report, author-list, and moderation route returns 404 as an address that does not exist (public page paths still carry the three public headers below).

| Environment variable | Purpose | Default |
| --- | --- | --- |
| `SHOWCASE` | Set to `true` to serve public pages, publish/withdraw/copy/report routes, and emergency moderation controls | Off (`false`) |
| `SHOWCASE_MODERATORS` | Comma-separated Firebase UIDs allowed to hide/show pages, suspend/restore accounts, and read open reports | Empty (nobody) |
| `SHOWCASE_MAX_CONCURRENT_READS` | Per-instance limit on concurrent public reads (`GET /d/<id>`, `GET /d/<id>/card.png`, `GET /showcase/pages/<id>/copy`, `POST /showcase/pages/<id>/opened`) | `32` |

| Request | Who | Result |
| --- | --- | --- |
| `POST /showcase/pages` | Signed-in account with a fresh sign-in (`github.com` also requires Turnstile, even when confirmed — see `#1495` vs `#1549`) | Rate-limited per account (`showcase-publish:<uid>`, fail-closed) and capped at one in-flight publish/draw per account per instance. Accepts `{ diagram, creditConfirmed: true, creditName? }` binding explicit author credit confirmation separately from the closed `PublicDiagram` payload (never inferred from email or token display name; empty string omits credit; unsafe/unconfirmed returns `400`). Validates the public copy (`#1492`), enforces suspension + daily (`10`/UTC day) and live (`50`) per-account limits, draws the card in the isolated worker (`<= 300 kB` PNG, stock/bare fallback), stops before publishing if the client disconnects, and writes `showcasePages/{id}`, `payload/current` (always storing pre-rendered inline SVG with `textDigest` and `svgVersion` when valid and `<= 550 kB`, even if `card.png` fell back to stock or bare), `card/current`, and the account's daily counter in one transaction. Returns `{ id, url, cardUrl, authorName, ... }` built under `https://sruja.ai/d/`. |
| `DELETE /showcase/pages/<id>` | The author (fresh sign-in) | Marks `state: 'withdrawn'`, scrubs `title` and `authorName` to `""`, and permanently deletes `payload/current` and `card/current` in one transaction, then evicts the instance-local HTML cache. Keeps ownership, state, dates, counters, and moderation logs. Non-owners receive `404` for hidden, withdrawn, or missing pages. |
| `GET /showcase/pages/<id>/copy` | Anyone (while visible, not suspended, `SHOWCASE` on) | `GET` or `HEAD`. Returns the validated public copy JSON and source metadata (`id`, `title`, `author`, `url`, `licence`). `Cache-Control: no-store`, `X-Robots-Tag: noindex`. |
| `POST /showcase/pages/<id>/opened` | Anyone (while visible, not suspended, `SHOWCASE` on) | Rate-limited per network address (`showcase-open:<counted-ip>`, fail-closed) without using the shared public read bound. Increments one of 16 sharded counter documents under `showcasePages/{id}/counters/` via atomic `FieldValue.increment(1)` so concurrent opens never contend with `withdraw` or `hide`. Stores nothing about the visitor. |
| `POST /showcase/pages/<id>/report` | Anyone, with Turnstile human check | Rate-limited per network address (`showcase-report:<counted-ip>`). Records `{ targetId, targetType, reason, details?, createdAt, status: 'open' }` in `showcaseReports` — never reporter UID, email, token, or IP. Returns neutral `404 { error: 'unavailable' }` for missing, hidden, withdrawn, or suspended pages. |
| `GET /me/showcase` | The author (fresh sign-in) | Lists the author's own pages (metadata only including frozen `authorName`, up to 200), keeping non-withdrawn (`visible` and `hidden`) pages ahead of withdrawn pages so live pages never drop off behind withdrawn history. Sums sharded `counters` using Firestore `sum()` aggregation (1 read per 1,000 entries) on live/hidden pages only and skips counter reads for withdrawn pages (omitting `opens` on withdrawn entries). |
| `GET /d/<id>` (`[a-z0-9]{16}`) | Anyone | `GET` or `HEAD`. Zero-script, zero-tracker HTML page with inline Unicode-preserving SVG (reusing publish-time SVG stored in `payload/current` only when `textDigest` and `svgVersion` match, or re-rendering via `publicDiagramSvg(..., { frame: false })`; falls back to the stock drawing and omits the copy link when no valid diagram payload exists), zero-JS CSS Fit / View actual size / 150% zoom controls, an expandable `<details>` HTML outline with full block names, types, directed connections, labels, and sync/async meaning, `"Shared by"` credit, licence link, and a labelled read-only URL input. Rendered HTML is cached gzip-compressed in a bounded in-memory LRU cache (64 entries, 8 MiB) checked only after live visibility and suspension checks pass. Neutral 404 HTML when off, missing, hidden, withdrawn, or author suspended. |
| `GET /d/<id>/card.png` | Anyone | `GET` or `HEAD`. Stored PNG card under the same checks; 404 otherwise. |
| `POST /showcase/pages/<id>/hide` | `SHOWCASE_MODERATORS` | Sets `state: 'hidden'` while retaining `payload/current` and `card/current` behind the `state === 'visible'` read check so `/show` can restore the page. Evicts the instance-local HTML cache and writes one moderation log entry without reported addresses. |
| `POST /showcase/pages/<id>/show` | `SHOWCASE_MODERATORS` | Restores a hidden page to `visible` when its payload is present (or `stockCard` is true). Refuses withdrawn pages with 409. Writes one moderation log entry. |
| `POST /showcase/accounts/<uid>/suspend` | `SHOWCASE_MODERATORS` | Marks `showcaseAccounts/{uid}.suspended = true` (preserving unrelated fields on the account document) and hides every currently `visible` page of that author (`hiddenBySuspension: true`), leaving individually hidden and withdrawn pages unchanged. Writes one moderation log entry. |
| `POST /showcase/accounts/<uid>/restore` | `SHOWCASE_MODERATORS` | Clears suspension (preserving unrelated account fields) and restores only pages with `hiddenBySuspension: true`. Writes one moderation log entry. |
| `GET /me/moderation/reports` | `SHOWCASE_MODERATORS` | Up to 100 newest open reports from `showcaseReports` via `.where('status', '==', 'open').orderBy('createdAt', 'desc').limit(100)` (requires the composite index from `server/infra/setup.sh`), projecting only non-reporter fields, capping `reason` at 80 and `details` at 1,000 characters. Paging and the close-report route arrive in `#1497`. |

Every public answer and public error (`404`, `503`) carries `Cache-Control: no-store`, `X-Robots-Tag: noindex`, `Referrer-Policy: no-referrer`, and a strict `Content-Security-Policy` with zero scripts and zero outbound connections (`default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src 'self'; connect-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`). Every showcase API response carries `Cache-Control: no-store` and `X-Robots-Tag: noindex`. `OPTIONS` on public paths returns `204` with `SHOWCASE_HEADERS`; `OPTIONS` on API paths returns `204` with `no-store`, `noindex`, and CORS headers for allowed origins. Every URL emitted by the page, publish answer, copy metadata, or Open Graph tags is built from `https://sruja.ai` and `https://app.sruja.ai`, never from request headers.

Public reads past `SHOWCASE_MAX_CONCURRENT_READS` return `503` with `Retry-After: 5` (and a `Retry` link on HTML responses) and log `showcase read bound reached` so private sharing stays responsive on the same instance. Monitor that log message with an alert before enabling `SHOWCASE`.

**Hide vs. withdraw retention & cache eviction.** `withdraw` permanently removes `payload/current` and `card/current`, scrubs `title` and `authorName` to `""`, and sets `state: 'withdrawn'` in one transaction (ownership, state, dates, counters, and moderation logs remain as needed; daily Firestore backups retain deleted content for 7 days). `hide` keeps those sub-documents behind the `state === 'visible'` check so emergency hides can be reversed by `POST /showcase/pages/<id>/show`. Both evict the instance-local HTML cache; other instances still re-check `state === 'visible'`, payload existence, and `suspended` in Firestore before serving any cached HTML, so withdrawn, hidden, and suspended pages immediately return 404 everywhere. Public reads use lock-free checks of `showcasePages/{id}`, `showcaseAccounts/{ownerUid}`, and `payload/current` so high read traffic cannot block a moderator's hide or suspend write, and a read racing with withdraw gets either the full page or 404.

**GitHub sign-in distinction (`#1495` vs `#1549`).** `#1549` lets any accepted sign-in (Google, or confirmed GitHub) skip Turnstile on *sealed* links. `#1495` requires Turnstile on *public page* publishes for `github.com` sign-ins even when confirmed. Google sign-ins with a fresh session skip Turnstile on publish.

## Private target plans

A signed-in user can explicitly sync a current drawing, target drawing and implementation history.
The service can read this data. It stores the latest complete copy per plan in Firestore under
`planAccounts/{account}/plans/{id}`, with a summary index on the parent document. The verified
Firebase user ID determines the account, including for people in the same Workspace. Existing share
links grant no access. A plan stays until its owner deletes it. Treat the index and plan documents
together when restoring backups or removing an account. Deleting a parent alone leaves subcollections.

`GET /plans` lists summaries. `GET /plans/{id}` returns the selected plan. `PUT` takes a name, JSON
text and the version last read (`null` to create). `DELETE` takes the last version. A stale write or
delete returns 409. Each user can keep ten plans, each up to 700,000 UTF-8 bytes of JSON text. All
operations use the Firebase bearer token, the existing session freshness checks and a combined
limit of 20 requests per minute per user.

## Optional hosted architecture assistant

The share service offers no paid models by default. Its runtime service account needs access to the provider secrets you enable. Keep keys in Secret Manager and bind them to the Cloud Run service. Never set them as browser build variables. Use dedicated API projects, choose text models supported by [Anthropic Messages](https://platform.claude.com/docs/en/api/messages/create) or [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create), and set spend controls with each provider.

1. Configure the exact HTTPS editor origin in `APP_ORIGIN` and include it in `ALLOWED_ORIGINS`. Confirm the trusted client address, the Firestore TTL on `uploadCounts.expireAt`, and a secret `LIMIT_HASH_KEY`.
2. For each enabled provider, bind `ASSISTANT_ANTHROPIC_KEY` or `ASSISTANT_OPENAI_KEY` and set the corresponding `ASSISTANT_ANTHROPIC_MODEL` or `ASSISTANT_OPENAI_MODEL` to its model ID. Requests cannot override the model or URL.
3. For drawing alone set `ASSISTANT_POLICY=drawing-only`. For a custom policy use a JSON object like the one below. Omit `temporary` to disable general public questions and drafts. Omit `drawing` to disable the drawing chat. Omit `workspaces` to disable organization-funded requests. Unsupported providers, missing provider credentials or invalid budgets disable the assistant.
4. Test `GET /assistant` from the editor using the intended account. It returns the permitted model IDs, mode and, when needed, the public Turnstile site key. Remove `ASSISTANT_POLICY` and retire old service revisions to stop new paid calls.

```json
{
  "daily": 100,
  "temporary": { "providers": ["openai"], "daily": 12, "perAddress": 3 },
  "workspaces": {
    "example.org": { "providers": ["anthropic"], "daily": 50, "perAddress": 10 }
  }
}
```

### Drawing chat

The drawing chat docks beside the canvas in the editor. The `?draw=1` link opens that same panel. The chat uses the existing share service. The configured drawing model must support function calls via the Responses API. Only a single completed drawing tool call can produce a preview. The optional `drawing` policy enables only the public drawing route. It requires the OpenAI secret binding above and both Turnstile keys. Set `ASSISTANT_DRAWING_MODEL` on the server to select the drawing model independently of the general assistant. The drawing route stays disabled without this setting. Confirm provider access, terms and spend controls before enabling it.

The server selects one drawing adapter at startup. Leave `ASSISTANT_DRAWING_AGENT` unset to use the existing `responses` adapter. Unknown names disable drawing. Clients cannot select an agent or endpoint.

To add an agent, implement `DrawingAdapter` in `src/drawingAdapters.ts` and register a fixed name and HTTPS endpoint. Encode the supplied skill and tool, then decode only one completed tool call. Keep verification, quota reservations, network limits and MCP validation in the shared server path. Never fall back to another agent after a request.

The `drawing-only` preset enables only diagram requests. It is equivalent to the following JSON. Preserve existing audiences and their overall limit if adding this to a shared deployment.

```json
{
  "daily": 100,
  "drawing": { "daily": 100, "perAddress": 20 }
}
```

`GET /assistant/draw` checks availability without submitting any diagram data. Each `POST` needs explicit approval and a message of up to 2,000 characters. Guests need a fresh Turnstile proof for the editor host and the `drawing` action. Signed-in callers use a verified Firebase ID token instead. Invalid sessions never fall back to guest access. Revisions include the current draft’s title, proposal, questions, blocks and connections, up to 16,000 characters. The client excludes earlier turns, saved diagrams, review checks and repository inputs. Visitors must leave sensitive information out of their messages. The server rejects source metadata and model overrides. The editor validates each draft before preview and opens a separate system only by explicit action.

The first response should cover the main flow from trigger to outcome. The editor accepts a connected graph of 2–16 blocks with typed or labeled relationships. If no applicable actionable check is returned, the server supplies one from an actual edge without a second inference. The author should verify the inferred choices and scope.

The drawing model must support a single function call. The backend discovers the bundled [drawing skill](src/skills/sruja-drawing/SKILL.md) and a restricted `draw_diagram` tool over an in-process MCP interface. The model cannot choose an MCP endpoint, resource, or additional tool. The preview uses the hosted draft schema without URLs or source fields. The editor tool has no grant, storage, network access or access to saved diagrams. The signed-in MCP endpoint is separate.

Only one validated tool call is accepted. The skill handles descriptions of products, software systems and technical workflows, plus edits to the current draft. The server requires the matching scope and an exact subject phrase from this turn before dispatch. It strips both fields before calling the preview tool. The server discards free-form responses and returns a fixed error for unsupported requests. A refusal after inference still uses one slot. Preliminary checks for common credentials and links are best effort. The skill guides relevance, while the tool boundary enforces allowed operations and data shape. Do not rely on semantic filtering to detect every sensitive or off-topic phrase.

Optional internal testing is off unless `ASSISTANT_DRAWING_TEST_START` is a fixed UTC ISO timestamp ending in `Z` with seconds and optionally three fractional digits (for example, `2026-01-01T00:00:00Z`). For seven consecutive 24-hour windows starting then, a fresh verified Google Workspace sign-in with both a confirmed `sruja.ai` hosted domain and matching verified email gets up to 100 drawing requests per account and 200 across the team per window. This is additional spend. It does not consume the public pool or spill into it when exhausted. Do not reset the timestamp on redeploy. After expiry ordinary limits resume automatically. The per-account counter uses a keyed hash. Identity and verification proofs never go to the model.

The drawing budget must be between 1 and 100 reservations per UTC day across all instances using the same Firestore database. The server caps drawings and revisions together at 20 per signed-in account or guest IPv4 address or IPv6 /64 each UTC day. Smaller configured limits are honored. Shared networks share an allowance. These anonymous limits cannot identify individual people. The global assistant limit also applies. A provider error or cancellation after reservation still spends a slot. The drawing counter survives hash-key rotation. Without this policy the sample remains available. Architecture Check has no AI endpoint.

A general temporary assistant POST requires a fresh Turnstile proof for the editor host and the `assistant` action. This public option is available to anyone who passes that check. It requires both Turnstile keys. Workspace POSTs require a Firebase Google sign-in within seven days and an exact verified Workspace domain listed in the policy. A bearer request never falls back to the public budget. Use a separate deployment for organizations requiring isolated provider credentials.

The top-level daily limit covers all provider calls. Each audience also has its own daily limit and a daily per-address limit shared across its providers. Use positive integers. Quotas reset at UTC midnight. Every request is subject to a separate 20-per-minute address limit. Daily reservations are atomic and remain spent on upstream failures or cancellation. A limiter failure blocks the call. Counts use the existing TTL collection with keyed hashes for addresses and audiences. Rotating the hash key resets the scoped counts, so plan rotation at the UTC day boundary. These are request quotas, not currency limits.

The service sends the submitted question (up to 2,000 characters), context (up to 16,000 characters) and Sruja’s instructions to one provider. It cannot retrieve a diagram through this route. Answers have a 1,200-token limit and drafts a 3,200-token limit, with a 35-second upstream deadline. The service does not save prompts or answers. For OpenAI Responses (`/v1/responses`), the server sends `store: false` to disable 30-day application-state storage for standard foreground text requests, but OpenAI separately retains abuse-monitoring logs for up to 30 days by default (longer if required by law or needed to protect services or third parties from harm, plus documented feature-specific exceptions). Do not claim zero data retention. See [OpenAI's API data controls guide](https://developers.openai.com/api/docs/guides/your-data). Provider billing policies apply, even if the browser cancels. Only send material approved for that provider.

#### Production drawing preflight and operator runbook

Run the read-only metadata check before enabling drawing chat and after any deployment or configuration change. It reads no secret payloads, makes no changes, makes no paid calls and prints only status lines without raw config values, emails or credentials.

```sh
PROJECT_ID=your-project-id REGION=us-central1 ./server/infra/drawing-preflight.sh
```

Exit codes:

- `0`: all automated metadata checks reported `PASS`. Manual checks listed as `MANUAL` (effective IAM, alert thresholds/delivery, OpenAI hard limit and retention tier, Turnstile widget) are still required.
- `1`: one or more checks reported `FAIL` (blocking misconfiguration or inability to describe Cloud Run metadata).
- `2`: zero `FAIL`, but one or more checks reported `WARN` (incomplete or unverified checks such as `valueFrom`/`secretKeyRef` config, active/scheduled extra test window, or missing/unnotified alert policies). **Do not treat exit code `2` as approval.**

Test the preflight logic offline with `bash server/infra/drawing-preflight.test.sh`.

| Area | Expected state | Remediation if `FAIL` or `WARN` | How to verify |
| --- | --- | --- | --- |
| Request quotas | 100% of Cloud Run `status.traffic` routes to the latest ready revision with no older tagged revision URLs; `ASSISTANT_POLICY` is `drawing-only` or JSON with `drawing.daily <= 100`, `drawing.perAddress <= 20`, no unintended audiences, `ASSISTANT_DRAWING_AGENT` unset or `responses`, `max-instances <= 5`. Values supplied via `valueFrom`/`secretKeyRef` are reported `WARN` (unverified, exit `2`) without reading payloads. Any configured provider key (`ASSISTANT_OPENAI_KEY`, `ASSISTANT_ANTHROPIC_KEY`) must be a Secret Manager reference even when drawing is disabled | Update only the intended Cloud Run env vars (`gcloud run services update`), shift/verify serving traffic, remove old revision tags, or remove `ASSISTANT_POLICY` and retire old revisions to stop paid calls | Re-run `drawing-preflight.sh`; confirm `traffic_revisions` is `PASS` and `GET /assistant/draw` returns expected mode/limit |
| Extra test budget | `ASSISTANT_DRAWING_TEST_START` unset unless running a fixed 7-day Workspace test window (up to 100/account and 200/team extra per 24h) | Unset `ASSISTANT_DRAWING_TEST_START` after testing; never reset the timestamp on redeploy | Re-run `drawing-preflight.sh` and confirm `test_window` is unset or expired |
| Secret permissions | Runtime and deployer accounts are distinct; direct unconditional secret-level binding grants the actual Cloud Run runtime SA `roles/secretmanager.secretAccessor` only (excessive roles such as `roles/secretmanager.admin`, `roles/owner` or `roles/editor` are rejected); no direct deployer or public binding exists | Remove unexpected or excessive direct bindings with `gcloud secrets remove-iam-policy-binding`; keep provider keys only in Secret Manager, never GitHub Actions or browser env | Re-run `drawing-preflight.sh` for direct unconditional bindings, **and** manually review effective IAM for inherited project/folder/org roles, conditional bindings and custom roles (never read secret payloads) |
| Firestore TTL | `uploadCounts.expireAt` TTL is `ACTIVE` | Re-run the `uploadCounts` TTL command in `server/infra/setup.sh` and wait for `ACTIVE` | Re-run `drawing-preflight.sh` |
| Monitoring and alerts | Enabled service-scoped alert policies **with configured notification channels** separately cover `errors` (5xx/`ERROR+`), `rate_limits` (429) and `drawing upstream` warnings for the target Cloud Run service. The script evaluates each condition individually (never joining across conditions) and accepts only flat conjunctive `conditionThreshold.filter` / `conditionMatchedLog.filter` expressions with positive exact `resource.labels.service_name="<service>"` equality and a positive signal; negated (`!=`, `NOT`, `-term`), `OR`, regex (`=~`, `!~`), grouped or MQL/PromQL/`conditionAbsent` queries are reported `WARN` (unverified) for manual review | Create enabled alert policies filtered to the target Cloud Run service with notification channels, including a log-based metric for `drawing upstream` without logging prompt bodies | Re-run `drawing-preflight.sh` (all three categories `PASS` only for supported simple filters), **and** manually verify actual alert coverage, thresholds, evaluation windows and notification delivery |
| Provider spend controls (manual) | Dedicated OpenAI API project with **Enforce a hard limit** enabled (separate from soft spend/usage alerts), billing alerts configured, and API data-retention tier matching `public/privacy.html` | Configure both **Enforce a hard limit** and spend alerts in the OpenAI project dashboard before setting `ASSISTANT_POLICY` (alerts alone do not stop spend) | Operator verifies **Enforce a hard limit**, alerts and retention tier in the OpenAI console (not visible to `gcloud`) |
| Turnstile widget (manual) | Widget restricted to the editor hostname; `TURNSTILE_HOSTNAME` set when serving one host | Update widget hostnames in Cloudflare Turnstile and align `TURNSTILE_HOSTNAME` | Operator verifies in the Turnstile dashboard |

## Configuring optional team features

Set the following service environment variables to `true` only after the prerequisites below are met. The setup script accepts `true` or `false` and defaults each to `false` on every run. Pass the chosen values again on subsequent runs. The site build accepts the matching repository variables set to `1`. Leaving them unset keeps the controls hidden.

| Service setting | Site setting | Prerequisites |
| --- | --- | --- |
| `REVIEW_WRITES` | `VITE_VERSION_REVIEW` | [Version review storage and index](#turning-reviews-on) |
| `NOTICE_WRITES` | `VITE_DISCUSSION_NOTICES` and `VITE_TEAM_DISCUSSION` | [Notice expiry](#turning-notices-on) |
| `DEPENDANTS` | `VITE_DEPENDANTS` | [Compatible publishers](#turning-dependants-on) |
| `SLACK_NOTIFY` | `VITE_SLACK_NOTIFY` | [A Slack app with three scopes and a redirect URL](#private-slack-notification-of-a-review) |
| `GITHUB_SIGN_IN` | None. The app reads it from `GET /config` | [A GitHub OAuth app in Firebase](#turning-github-sign-in-on) |
| `LIVE_SESSIONS` with `LIVE_FIRESTORE_DATABASE` | `VITE_LIVE_SESSIONS=1` and the service must advertise it in `GET /config` | [A database of their own, and the rest](#turning-live-sessions-on) |
| `LIVE_CONTROL` | None yet. The app reads `liveControl` from `GET /config` | [Control of the drawing](#control-of-the-drawing) |
| `GOOGLE_SMTP_USER` with `GOOGLE_SMTP_APP_PASSWORD`, optional `GOOGLE_SMTP_FROM` | None | [Google Workspace mailbox and app password](#emailing-the-owner-when-a-sign-in-is-added) |

The optional teammate access scan uses `GET /s/<name>/review?view=assignments` for each owned team link. Only callers allowed to request reviews can read this list. Each outstanding assignment includes a version number and address for matching in the browser. Decisions, notes, account IDs and versions no longer in history are excluded.

The optional portfolio scan pairs `GET /s/<name>?view=portfolio` with `GET /s/<name>/review?view=standing`. Both require link access. The client checks the creation timestamp and version before accepting the review. The second response includes only those two identifiers, the latest outcome, counts of reviewers, approvals and change requests, and the number of the last approved version or null. For owners and publishers with outstanding decisions it also includes `missingAccess`, the number of undecided reviewers unable to open the link. Other readers do not receive that field. A review request with no decisions is waiting. A version without a request is unrequested.

### Turning GitHub sign-in on

Off until the service environment has `GITHUB_SIGN_IN=true`. Until then every GitHub sign-in is refused. `GOOGLE_CLIENT_ID` must be set too.

1. In GitHub, create an OAuth app whose callback is `https://<auth domain>/__/auth/handler`.
2. In Firebase Authentication, enable the GitHub provider with that app's client ID and secret. Keep one account per email address.
3. Set `GITHUB_SIGN_IN=true` and `GITHUB_CLIENT_ID=<the OAuth app's client ID>` on the service. The ID is not a secret.

A GitHub account can make links for named people and open the ones it is named on. Workspace links and the
directory stay with Google, because only Google can say which Workspace an account belongs to.

At sign-in the app sends GitHub's access token to `POST /me/session` once. The service asks GitHub for the numeric
account ID and the verified primary address, stores both as Firebase claims, and does not keep the token. An account
without a verified primary address gets 403 `email`. The address counts for seven days, then the person signs in again.

Firebase refuses a GitHub account whose address already signs in with Google. The app then posts the token to
`/me/session` without a Firebase token, and the service adds GitHub to that Google user, so either opens the one account.
It does so only when GitHub calls the address primary and verified, the Google sign-in has the same verified address, and
no other GitHub account is there. GitHub names the OAuth app of each token, and a token of any app but `GITHUB_CLIENT_ID`
is refused. Without `GITHUB_CLIENT_ID` no accounts are joined, and the app points to Google instead. Workspace links stay
with Google sign-ins on a joined account too.

Before turning it on, check with test accounts what Firebase does when one address signs in with GitHub first and Google
second. It is expected to keep the user, and so the links it owns, and to drop the GitHub sign-in, which then stops working here.

To turn it off, set the switch back to `false`. Links stay stored, and GitHub accounts cannot open or change them until it is on again.

### Emailing the owner when a sign-in is added

Off until the service has both `GOOGLE_SMTP_USER` and `GOOGLE_SMTP_APP_PASSWORD`. When it is on, the service sends one plain-text email
when GitHub is added to an account that used Google, or Google to one that used GitHub. It goes to the account's
verified address. An ordinary sign-in sends nothing. The sign-in waits at most seven seconds for Google SMTP, less when GitHub
was slow, and works when the email fails. A failure is logged as `sign-in notice not sent`, without the address, and is not
tried again. Two first sign-ins at the same moment can each send one.

1. Enable two-step verification on the sending mailbox. If Workspace policy allows it, create a dedicated
   [Google app password](https://myaccount.google.com/apppasswords) for Sruja. Never use the account password.
2. Store it in Secret Manager as `google-smtp-app-password` and grant the service account access to that secret.
3. Set `GOOGLE_SMTP_USER` to the full mailbox address. Delivery uses TLS on `smtp.gmail.com` port 465.
   By default the sender is the mailbox. Set `GOOGLE_SMTP_FROM` only for an alias configured in Gmail under Send mail as.
   For example, to use the mailbox directly on a service with no previous sender configured, run
   `gcloud run services update "$SERVICE" --project "$PROJECT_ID" --region "$REGION" --update-env-vars GOOGLE_SMTP_USER=accounts@example.com --update-secrets GOOGLE_SMTP_APP_PASSWORD=google-smtp-app-password:latest`.
   When migrating, stage the Google settings alongside the old credentials. Keep the existing `MAIL_FROM` and
   provider secret binding unchanged so the current revision can still deliver notices. Deploy the new image.
4. With a test account, sign in with GitHub first and Google second. Check that one notice arrives from the expected
   address and that signing in again sends nothing. Only after verifying delivery on the new revision, remove the old
   provider secret binding and `MAIL_FROM`, then revoke the previous key.

To turn off notices, remove `GOOGLE_SMTP_APP_PASSWORD`. To rotate it, add a new secret version, deploy a new
revision, verify delivery and revoke the old app password in Google.

## Updating an existing service

After maintainer approval, update only the intended switches on the existing image. For example,
`gcloud run services update "$SERVICE" --project "$PROJECT_ID" --region "$REGION" --update-env-vars REVIEW_WRITES=true`
preserves the other environment settings. Verify the prerequisites in the feature section first.
The initial setup script deploys the latest tag and replaces the environment list. The deployment
workflow uses commit tags, so rerunning setup can change the image and drop unrelated settings.

Confirm all traffic reaches the new service before exceeding 20 readers or publishers on any link.
Older builds can reject the larger access list and lock out even the owner. Once a link exceeds
the old limit, fix forward with a compatible build.

## Hosted rollout status

Checked 2 January 2027 against the [site build](../.github/workflows/ci.yml), repository variables
and the [service switches](src/main.ts) at the deployed image commit `8ae936c7`. These are the settings
for sruja.ai. A self-hosted build can use different settings.

| Feature | Site build | Cloud Run | Next decision |
| --- | --- | --- | --- |
| Team discussion | `VITE_TEAM_DISCUSSION=1` | `FEEDBACK_WRITES` always on (set in code) | Keep available. Verify the standalone build before retiring the switches. |
| Discussion notices | `VITE_DISCUSSION_NOTICES=1` | `NOTICE_WRITES=true` | Verify the waiting lists with a test account: a second account asks a fresh question, and the owner sees the Library dot on returning to the tab (or opening the Library) at least five minutes after its last fetch. |
| Version reviews | `VITE_VERSION_REVIEW=1` | `REVIEW_WRITES=true` | Verify the reviewer queue and expired access with an authorized fixture. |
| Dependants | `VITE_DEPENDANTS=1` | `DEPENDANTS=true` | Check visibility across teams before recording dependencies. |
| Private Slack notifications | `VITE_SLACK_NOTIFY=1` | `SLACK_NOTIFY=true`, pilot workspace `sruja.ai` | A live installation exists. Review the pilot workspace's access before widening. |

[Rollout approval](https://github.com/sruja-ai/sruja/issues/852) is pending. Before changing defaults,
measure startup budgets on Linux with all five client features compiled in. Enable and verify the service
first, then publish the matching client. Keep endpoint and sign-in configuration deployment-specific.

- [Following links](https://github.com/sruja-ai/sruja/issues/773) uses the ready collection-group
  index on `watchers.uid`. Production logs show successful `GET /me/watching` responses. Confirm a signed-in
  reader sees the followed link and the new-version dot after a reload.
- [Review expiry](https://github.com/sruja-ai/sruja/issues/855) is enforced at read time. The link
  must still be current and unexpired. Firestore deletes records asynchronously. All nine TTL policies
  were active, including `reviews.expiresAt` and `waiting.expiresAt`, and the collection-group index
  on `reviews.waitingFor` was ready. Neither policy status nor a route test establishes that a particular
  expired production record has been deleted.

## Anyone with the link

Changes to the drawing stay local until the author updates the snapshot. The edit credential is separate
from the link. A signed-in owner can also update or remove a snapshot they own.

| Request | Result |
| --- | --- |
| `PUT /s/<name>` | Store an encrypted snapshot. Returns 201 on creation or 200 on replacement. |
| `GET /s/<name>` | Return the encrypted bytes, or 404 if missing or expired. |
| `DELETE /s/<name>` | Remove the snapshot and return 204. |

The shared service endpoints are `GET /config` for client settings and `GET /health` for the Cloud Run health check.

## My team

Any Google account can create a team link, personal or Workspace, after a recent sign-in through Firebase.
The editor reads `personalTeams: true` from `GET /config`, which older services do not send. An account that
signed in before the service took personal accounts signs in again once.
The service confirms the linked Google account at session start and requires a verified email.
An absent Workspace claim alone never authorizes creation.

The first PUT for a personal link must send `audience: "personal"`. Older services reject that value.
The record carries `personalTeam: true`, no Workspace domain, and a permanent `named` audience.
Updates send `named`. The owner starts alone and can add verified Google addresses, including
Workspace accounts. First access binds each address to its account. These links cannot be
listed, opened to a Workspace, or moved by the Workspace recovery script.

A first publish from an account that owns 50 live personal links returns 409 `links-full`. Updates, renewals and
ownership hand-overs are not limited.

Do not roll back to v0.7.3 or older while personal links exist: from reading that code, it would let any personal account
that has the link open it. Versions 0.8 to 0.11.1 refuse personal links. Version 0.12.0 and later support them.

For Workspace links, the following access rules apply. Without a token, a read returns
404 `none`, as if the link did not exist. An invalid or expired token returns 401. A valid sign-in from a
different Workspace returns 403 `team` on a direct read. A colleague outside the named audience
gets 403 `restricted`. Neither answer includes details about the link.

#### Reads are counted

Opening a team link, its head, its history, one version, the access answer (including the renewal answer of a stopped
link), starting or stopping a watch, the watching list, the live status, and the `tasks`, `standing` and `assignments`
projections each count as one read against 1500 reads per account per minute, under the key `read:<uid>` of the same
limiter the writes use. The limit counts requests, not billable reads: a request is one count whatever it goes on to
read, and the sign-in check and the link's own record are read before the count, so a request refused with 429 has
already cost both. The count is taken after the caller is admitted and before any further document is read, so a
refusal (401, 403 or 404) is never hidden behind a 429 and is never counted, and a refused watch never opens the
transaction a publisher's own would contend with. A page asks its link's head at most once a minute; with live
sessions on it also asks the live status every fifteen seconds, and the access answer beside it while no session runs,
so nine reads a minute in all. A portfolio scan makes one request per listed link (three with tasks and reviews), and
an access scan one per link owned (two with review assignments). Two full scans of a directory of 200 links with tasks
and reviews are 1200 requests, and leave room for open pages and to open links in the same minute; an access scan with
assignments is 400. Past the budget the answer is 429 `often`.

The read count is kept in the memory of the service instance, not in Firestore, unlike every write count. A count in
Firestore is a write transaction on one document per account and minute, so two of an account's requests that overlap
(a scan and a page asking its link's head, access, live status and watching list) contend on that document, and the one
that loses is refused with 429 as if it were over its budget, far below 1500; a scan then loses links. It also bills a
write for every read the budget is there to make cheaper. In memory a count is a lookup: nothing contends, nothing is
billed, and Firestore being down does not reach it. The count is of one instance alone. The service is capped at five
instances, so an account is allowed at most five times 1500 reads a minute over all of them, which still bounds the
cost. Nothing is kept past the minute counted in, and nothing but the key and its count is kept or logged.

A route with a limit of its own is not counted twice. A dependants question and a directory search stop at twenty on
`directory:<uid>`, the waiting reviews on `reviews:<uid>`, the notices on `notices:<uid>`, and each MCP and assistant
request on a key per address. `GET /me/shares`, `GET /s/<name>/hooks`, `GET /s/<name>/listing`, `GET /s/<name>/slack`
and `GET /s/<name>/teams` are not counted: they are asked for one link by its owner or a publisher, outside any scan,
and cost at most one small document read beyond the link's own record. (#1002)

| Request | Result |
| --- | --- |
| `PUT /s/<name>` | On creation, set `audience` to `named` to start with the owner alone. The default is `workspace`. For updates, send the current version in `If-Match`. A mismatch returns 409 `version`. An update sends as `audience` the one its publisher was shown. If the link is for other people by then, it returns 409 `audience` and publishes nothing. An update that sends none is refused the same way once a link has been opened up from named people to the Workspace. An update to a link that has stopped returns 404 `none` and does not make it again. |
| `GET /s/<name>` | Open the published diagram. |
| `GET /s/<name>/head` | Check the current version. |
| `GET /s/<name>/versions` | List version history without diagram bodies. |
| `GET /s/<name>/versions/<n>` | Read one version. |
| `PUT` or `DELETE /s/<name>/watch` | Start or stop watching a link. |
| `GET /me/watching` | List active watches the person can still read. |
| `GET /me/shares` | List the person’s live links. Team links require current read access. |
| `GET /s/<name>/listing` | Show the link owner whether the link is listed, with the title, purpose, team and block names the directory would show. |
| `PUT` or `DELETE /s/<name>/listing` | List the link in the directory of its Workspace, or unlist it. Owner only. Returns 400 `full` when the Workspace lists 200 links, and counts against the same limit per person as a search. Anyone outside the Workspace gets the same answer as for a link that does not exist. |
| `POST /s/<name>/cancel` | Settle a first publish whose answer was lost. Returns `{"made":true}` when the caller owns a link under this name, and leaves it alone. Otherwise returns `{"made":false}`, and a first publish by the caller that arrives within a day is refused. |
| `GET /s/<name>/access` | Tell a teammate their part in the link: owner, publisher, invited, offered the ownership, or reader. Everyone with access learns whether the link is for the Workspace or named people. Only the owner gets the readers, publishers, the open offer and the last 150 changes. |
| `POST /s/<name>/access` | Change who may read, comment, publish or take ownership. See below. |
| `GET /s/<name>/feedback` | List all threads for readers of this link. Returns `{linkMadeAt, threads}`, oldest first, with `canComment: false` for read-only access. |
| `GET /s/<name>/feedback?view=tasks` | Return `{tasks}` for authorized readers. Each open task includes only `thread`, `owner`, `due` and the original `version`. |
| `POST /s/<name>/feedback` | Start a thread (201), reply, edit or verify a follow-up, resolve or reopen (200). Returns `{id}` for that thread. |
| `GET /s/<name>/review` | The reviews of this link for the reader: which version is approved and by whom, every version a review was asked for, and what the reader themself may do. |
| `POST /s/<name>/review` | Ask for the review of one published version (201), or approve it or ask for changes (200). Each is checked against the link as it is at that moment. |
| `GET /reviews` | What waits for the caller’s decision on every link of their Workspace that they can open now, the newest request first. |
| `GET /me/notices` | The discussions that wait for the caller, on every link they can open now, the newest first. See below. |
| `POST /me/notices/read` | Mark discussions as read. Returns `{"ok":true}` whether or not they were waiting. |
| `GET /directory?q=&team=&cursor=` | Search the listed links of the caller’s Workspace by title, team or block name, 20 at a time. `team` keeps only the links of that team, and the answer names every team there is to choose from. |
| `GET /s/<name>/dependants` | The listed systems whose published version points at this one. Answers only with `DEPENDANTS` on. See below. |
| `GET /s/<name>/live` | For someone who may open the link: the live session running on it now, or that none is. Answers only with live sessions on. Counts against the read budget, like opening the link. |
| `PUT /s/<name>/hooks` | Let the link owner configure publication notifications for Google Chat, Slack, Teams or Logic Apps. |
| `GET /s/<name>/slack` | For people who may ask for a review: the Slack workspace the owner connected to this link, or that none is. Never its token. |
| `POST /s/<name>/slack` | `{"action":"connect"}` (owner): start Slack OAuth for the invited workspace. `{"action":"use-workspace"}` (owner) checks membership and connects a previously installed workspace. `{"action":"notify","linkMadeAt":"…","version":2,"reviewer":"ben@acme.example"}`: tell that one reviewer privately. See below. |
| `DELETE /s/<name>/slack` | Disconnect this link only (owner). |
| `POST /slack/interactions` | Optional signed Slack buttons and form submissions. Requires `SLACK_ACTIONS=true`, Slack notifications and review writes. |
| `POST /chat/interactions` | Optional Google Chat card actions. See the [pilot requirements](../docs/sharing-deploy.md#google-chat-review-pilot). |
| `POST /slack/events` | Verify Slack’s signature over the raw body and process URL verification, uninstall and bot token revocation. |
| `GET /slack/callback` | The fixed page Slack sends the browser back to after a connect. It exchanges nothing: it checks the one-time `state` and redirects the code and state to the app fragment so the owner finishes from their own session. |

### The Workspace directory

Links start unlisted. Listing a link leaves its audience alone. Only links the caller can open contribute to the
results, total, team choices and page cursors. An entry has the title, the purpose and owner written on the main diagram, the version and
time of the last publish, and the names of up to 300 blocks. A search returns up to five matching blocks for each
link, with the ids of their diagrams. It never returns a diagram, a comment, a note, who owns the link or its settings.

Email addresses are left out of every text in an entry.

The listing is two fields on the link’s own Firestore document, `listedDomain` and `directoryEntry`. There is no
separate index to repair. `directories/<workspace>` holds only the time of the last listing there, so that two listings
at the same time are counted one after the other. Listing, unlisting and publishing are transactions on that document, so a write that fails
leaves the last entry and a retry is safe. Stopping the link removes the entry with it. An expired link is left out of
every answer before Firestore deletes it. One that is published again after it expired starts
unlisted.

A team link stays in the Workspace it was made in, with its history, watchers and channels. Publishing it from another
Workspace returns 403 `team`: the owner stops it and makes a new one.

Each version, watcher and channel carries its link's expiry, and the TTL policy takes it when that time passes. A
publish moves the link's expiry to the day of the publish plus the link's life, and moves theirs in the same
transaction, later or earlier: a link that is still open keeps what is under it. A link that is published again after
it expired moves whatever the TTL has not yet taken as well.

### Who depends on a system

A block can stand for a system another team published, and the diagram then holds the id of that team link.
`GET /s/<name>/dependants` answers the other way round: `{"systems":[{"id","title","team","version","publishedAt"}]}`, by
title, for every system whose published version has a block that points at this one. It names direct neighbours only.

Both ends must be listed in the directory of the Workspace, and the caller must be able to open both now. For a system
the caller cannot open, the answer is 404 `none`, the same as for one that does not exist. A system that points here and is closed to the caller
is left out. The answer has no count, no pages and no sign that anything is missing. An account outside a Workspace gets 403 `team` for any id.
A question counts against the same limit per person as a search, before the link is looked at.

What a link points at is recorded in `dependsOn` on its own Firestore document, one text `<workspace>/<id>` for each
system, with the team of its directory entry in `dependsOnTeam`. Both are written with the listing, by the transaction
that lists the link or publishes a new version. So they always belong to the published version: a publish that is refused, loses
to another or fails changes neither. Unlisting removes them, and stopping the link removes the document. An expired link is
left out before Firestore deletes it. A link records the first 300 different systems.

An id can be used again. A system that points here counts only if it was published after this link was made. If the
link was made again under its id, publish the systems that point at it again.

The query asks only for live links: `dependsOn` contains the system and `expiresAt` is later than now. Firestore needs a
composite index on `shares` with `dependsOn` array-contains and `expiresAt` ascending; `setup.sh` creates it, and
`docs/sharing-deploy.md` names it. The query has no limit, so ended links cannot hide live ones. It would fail if
someone exempted `shares.dependsOn` or `shares.expiresAt` from indexing. Expired links need no TTL cleanup before they
are left out.

A directory holds 200 live links, so a system has 199 live dependants at most. The query reads at most 200 live
documents, and the answer then costs about 201 document reads: one for the system, 199 for the query and one for the
rate limit. The first time a named reader sees a restricted link, tying the grant to their account takes one more read and one write for that link.

#### Turning dependants on

Off until the service environment has `DEPENDANTS=true`. Until then nothing is recorded, and the route returns the same 404 `unknown` as a path that does not
exist. Turn it on in a later change, once this version, or a later one, serves all traffic. Make sure `server/infra/setup.sh`
has created the composite index on `shares` (`dependsOn` array-contains, `expiresAt` ascending) and that it is `READY`
(`gcloud firestore indexes composite list --collection-group=shares`); no data migration is needed.
A link listed before that is recorded at its next publish, or when it is unlisted and listed again. Until then it is missing from the answer.

Turning it off, or rolling back to an earlier version, is safe. A publish then removes what was recorded, and an unlisted
link is left out of the answer even where an earlier version left its fields behind. Afterwards, publish those links again to record them.

### Readers, publishers and the owner

The person who made a team link owns it. A link starts open to the Workspace unless its first publish
includes `"audience": "named"`. Use `POST /s/<name>/access` to change it later. For example,
`{"revision":"…","change":{"action":"grant-role","role":"viewer","email":"ben@acme.example"}}` adds a Viewer and
`{"action":"set-audience","audience":"named"}` restricts the link. Each change counts against the
same limit per account as publisher invitations.

| Action | Who | What it does |
| --- | --- | --- |
| `set-audience` with `audience` | Owner | Choose `workspace` or `named`. Both keep the reader list. |
| `grant-role`, `set-role` with `email` and `role` | Owner | Grant or change `viewer` or `commenter` with the current revision. A change preserves the account binding. |
| `add-viewers` with `emails` | Owner | Add new addresses as Viewers in one revision-checked change. Existing grants stay intact. |
| `add-reader`, `remove-reader` with `email` | Owner | Add or remove one Workspace address. At most 100 readers. |
| `add-readers` with `emails` | Owner | Send up to 100 addresses in one revision-checked change. An invalid address, stale revision or too many new readers cancels the whole change. |
| `invite`, `remove` with `email` | Owner | Name a colleague as a publisher, or take that away. At most 100. |
| `offer` with `email`, `withdraw` | Owner | Offer the ownership to one person, or take the offer back. |
| `accept-invitation`, `decline-invitation` | The person invited | |
| `accept-ownership`, `decline-ownership` | The person offered it | |
| `leave` | A publisher | |

Deploy role enforcement to all share service instances before releasing the picker. Older services allow discussion writes by every reader. Existing grants without a role and legacy `add-reader` and `add-readers` requests retain Commenter behavior. New clients use explicit roles. A Workspace member without a named grant can comment. An explicit Viewer grant restricts discussion writes for the bound account unless it also owns or publishes the link. Review assignments are independent of these roles.

Roll out this service to every instance before growing a roster beyond 20. Earlier versions reject larger rosters.

Every answer about access has a `revision`, which is another text after each change. Send
`{"change":{"action":"set-audience","audience":"named"},"revision":"…"}` to make a change only on the access you were
shown. If anything changed since, it returns 409 `changed` and does nothing. In this form an `invite` or `offer` to
someone who cannot open a restricted link also names them a reader, in the same transaction or not at all. When the answer to a change
is lost, `{"change":{"action":"settle"}}` gives the access a new revision and returns it, so the lost change can no longer
be made. It is for the owner, publishers and people with an open invitation or offer.

With `named`, only the owner, accepted publishers and named readers can open the link. A change sent without a revision does not
name readers by itself, so give a new
colleague read access before asking them to answer an invitation or offer on a restricted link.
The first read with a verified address binds that reader to the account, including a directory or
watching result. Only the owner sees reader addresses and whether each has been bound. Repeating
`add-reader` leaves a binding intact. To grant a reused address to someone new, remove it first.

Publishing, renewing or listing a link keeps its audience. A handover makes the previous owner a
named reader by account. If that would exceed 100 readers, make room before transferring ownership.
A reader who joined with an address the previous owner has now keeps their place. The address then
stands twice, and removing it removes both.
A reader grant and a publisher grant are separate. Remove both to end access for someone who has both.

Chat channels stay saved while the audience is `named`. Publishing sends no channel messages.
Adding or testing a channel returns 403 `private-channel`. The owner can still inspect or remove
channels. Switching back to `workspace` resumes notices on future publishes.

A publisher can publish a new version against the latest one. The owner alone lists the link, sets its chat channels,
chooses how long it works, changes access and stops it. The owner cannot leave without a successor.
A publisher who leaves and loses read access gets 204 with no link details. The owner written on the diagram gives no rights.

An invitation or offer names an email address and lapses after 30 days. Only someone signed in from the link’s own
Workspace with that address can accept it. Accepting ties it to their account, so the address gives nothing from then on.

Access is one JSON string, `access`, on the link’s Firestore document. Older links without an audience
stay open to their Workspace. An unreadable audience blocks access. No migration or new query index is needed.
A service version from before audiences does not know `named` and would open a restricted link to its Workspace, so once
one exists do not roll the service back past the version that added them. Roll forward with a fix instead.
Each change and each publish checks access inside its own transaction, so a publisher who is taken away cannot finish a publish. 409 `none` means that the invitation or
offer is no longer open.

### Feedback on a version

Commenters, accepted publishers and owners with verified addresses can write. The transaction rechecks discussion access for every write, including replies and updates to existing threads. Each POST counts against 20 changes per account per minute. Each full `GET` of the threads or of the reviews counts against 20 reads per account per minute, separately from the writes. The `?view=` projections the portfolio and access scans use (`tasks`, `standing`, `assignments`) count against the account's read budget instead, described under [Reads are counted](#reads-are-counted).
The service checks read rights again in the transaction. It takes the author and time from the sign-in
and server clock. Removing read rights cuts off access at once. Other readers still see earlier messages.

| POST body | Who can send it |
| --- | --- |
| `{"action":"start","linkMadeAt":"…","version":2,"anchor":{"kind":"link"},"text":"Why the change?"}` | A person with discussion write access |
| `{"action":"reply","id":"…","text":"For faster reads."}` | A person with discussion write access |
| `{"action":"resolve","id":"…"}` or `{"action":"reopen","id":"…"}` | The starter, owner or an accepted publisher |

A thread starter, owner or accepted publisher can add a follow-up to an open thread with
`{"action":"follow-up","id":"…","revision":0,"task":{"owner":"QA","due":"2027-03-01","text":"Check duplicate orders"}}`.
Use the latest `followUp.revision` when editing or clearing a task. Use zero only before the first change.
A stale revision returns 409 `none`. Refresh and reconcile before retrying. Set `task` to `null` to clear it.
The revision continues to increase after clearing. The service trims owner and text and requires
1–100 and 1–500 UTF-16 code units respectively. The deadline must be a calendar date in YYYY-MM-DD format.

Open tasks in the full discussion include `latestVersion`. A person who may resolve can submit
`{"action":"verify","id":"…","version":3,"eventCount":6,"note":"One receipt after retry"}`.
Use the latest published version and the length of `events` plus `omittedEvents` (both default to zero).
The transaction rejects a changed version, changed history or missing open task with 409.
It records a resolve event with `verification: {version, note}`. The note must contain text and fit 500 UTF-16 code units.
All discussion readers can see the retained result. The task list omits it. Verification leaves review decisions unchanged.

The owner label grants no access and sends no email. Link readers can see the 25 latest task events
including earlier text, changes in resolution, verified actor addresses and times. `omittedEvents` counts
older events discarded by this limit. Clearing a task keeps these events until they age out or the thread
is deleted. The task summary excludes resolved threads. Reopening restores a retained assignment.

The service orders simultaneous thread starts per link within each running instance. Replies, task
edits and resolutions wait only for writes to the same thread. Each request checks access again
against the current link. Thread starts and access changes that read only the link use an atomic
batch guarded by the link document’s update time. A conflicting update retries the access check.
A missing receipt leaves the result uncertain, so refresh before resending. Reads of additional
documents, including version history and eviction candidates, use a Firestore transaction. Run
`bun run test src/routes/feedbackExchangeFirestore.test.ts` in this directory with
`FIRESTORE_EMULATOR_HOST` set to test a 100-reader discussion, publication and verification cycle.
The test uses synthetic accounts with one and five independent service instances and Firestore clients.
The five-instance case also exercises account rate limits and discussion notices behind a shared office IP.
The emulator cannot measure deployed network latency.

Each thread write also saves an `openTask` field containing the owner label, due date and original version,
or null for a thread without an open assignment. The portfolio reads those fields and expiry and link
identity in the same transaction that checks access. It skips version history. For a live thread saved
before this field existed, the service reads the original thread as a fallback, in batches of up to ten.
The next edit writes the field. No migration is needed. Field selection reduces the data transferred,
while each thread still counts as a document read.

Copy `linkMadeAt` from the list into each start. A link stopped and made again under the same id has another value, so
a question meant for the earlier link’s readers returns 409 `none`.

Use `{"kind":"diagram","diagram":"shop"}` for one diagram in a bundle.
For a block or connection, send its kind, diagram and id. For example,
`{"kind":"block","diagram":"shop","id":"cart"}`. Use the edge id for a connection.
Set `diagram` to `null` for a single diagram.

For a scenario in a bundle use `{"kind":"diagram","diagram":"shop","scenario":{"flow":"checkout","step":"pay"}}`.
For a single model use `{"kind":"link","scenario":{"flow":"checkout"}}`. Omit `step` for the whole scenario.
Both ids take up to 128 characters. Step numbers follow playback order including inherited steps.
Parallel actions share their containing step. The service copies the published scenario name and optional
step number into the thread title. Deploy the service before the client. Older clients can still open
the containing version or diagram. Older services refuse the additional fields.

A question can name a block or connection in `about`. For example,
`{"kind":"question","diagram":"shop","question":"team:cart","about":{"kind":"block","id":"cart"}}`.
Without `about`, it asks about the whole diagram. The service checks that the target exists in the
named version and copies up to 500 characters of its words into `words`. For a whole diagram it
copies the diagram name, or “Whole diagram” for a single diagram. The service does not vouch for
the question key. The page uses its own rules to show the question.

A link holds 100 threads. When full, starting a thread deletes the one that has been resolved
the longest. If all 100 are open, resolve one first. Each thread takes 20 replies.
Messages take 1 to 1,000 characters after trimming.
Diagram, block and connection ids take up to 128 characters and question keys up to 2,048.
Each POST can hold 24 KiB. See the [request and response types](../src/io/linkFeedback.ts).
Treat all words as plain text. The service returns 400 with `feedback-message` for a blank or
long message, `threads-full` for a full link or `replies-full` for a full thread. A missing target
or thread returns 409 `none`. The link itself may still be open.

Each thread keeps its original version and anchor. `current` says whether that version is the latest.
`inHistory` says whether its numbered copy can still be opened. A reused id in a later version
does not move a thread. Commenters can still reply after the version leaves history.

Firestore keeps one JSON string per thread under `shares/<name>/threads/<id>`. The link holds the
thread ids so two writers cannot take the same last spot. Each thread has its link’s creation time
and expiry. A live renewal reads only thread metadata and updates only the expiry dates. Stopping it deletes the threads.
Expiry cuts off access even before cleanup. Publishing after expiry starts with no threads.

#### Turning feedback on

Writing is on. Setting `FEEDBACK_WRITES` in `src/main.ts` to `false` turns it off, and every POST from a reader then returns
503 `setup`. A service version from before feedback drops the list of threads when it publishes, and leaves the threads behind
when it stops a link. Before turning writing on in another project, check that:

1. this version, or a later one, serves all traffic and no earlier revision is still running, and
2. `server/infra/setup.sh` has run and the TTL on `threads.expiresAt` is active.

The app has its own switch: **Team discussion** is in its More menu only in a build made with `VITE_TEAM_DISCUSSION=1`.
Turn writing on in the service first, then make that build. `scripts/smoke-discussion.mjs` tries both together with two
people, against this service over a database in memory. To try it by hand, run `bun run dev:discussion` from the root and
open the addresses it prints. It needs no account.

After that, do not roll back past the version that added feedback. Turn writing off or roll forward with a fix instead.
Both keep the threads that exist.

The setup script enables TTL on `versions.expiresAt`, `watchers.expiresAt`, `hooks.expiresAt`,
`threads.expiresAt`, `reviews.expiresAt` and `waiting.expiresAt`. The script also creates the index on `watchers.uid` used to list watched links, the
one on `reviews.waitingFor` used to list what waits for a reviewer, and the composite index on `shares` (`dependsOn`
array-contains, `expiresAt` ascending) used by `GET /s/<name>/dependants`. Neither feedback nor reviews need a migration. For an existing project, verify the TTL policies and indexes separately.

### Notices of a discussion

A reply is told to everyone who wrote in the thread, except the person replying. A new question is told to the owner of
the link, unless they asked it. Someone who can no longer open the link is not told. Resolving a thread tells nobody, and
nothing is sent by email or chat.

`GET /me/notices` returns `{notices}`, at most 50, with one entry for each thread:
`{link, title, thread, kind, words, by, at, messages}`. `kind` is `question` or `reply`. `by` and `at` are of the message
the person was told of last, and `messages` is how many the thread held with it.
See the [request and response types](../src/io/linkNotices.ts).

`POST /me/notices/read` takes `{"threads":[{"id":"…","messages":3}]}`, 1 to 50 threads, with how many messages of each the
person has been shown. A reply that arrived after those stays unread. It counts against 20 changes per account per minute.

Firestore keeps one document for each thread that waits for a person, `notices/<account>/waiting/<thread>`, with the id of
the link, the kind and the number of messages. It has no names, titles or message text. Those are read from the link and the
thread on each GET, after the same access check as opening the link. A link that was stopped, has expired, was made again
under the same id or is closed to the person now is left out, and is not counted. So is an entry that cannot be read.
Each GET counts against 20 per account per minute. It reads up to 250 entries, the newest first, and at most one document for
each of their links and threads.

An entry whose link was stopped, has expired or was made again is deleted when a GET finds it, because that thread never
comes back. An entry of a link that is only closed to the person is kept, because access can come back. More than 250 of
those, all newer, would hide an older thread until they expire.

A notice is written in the same transaction as its message, so both are saved or neither is. It is written without being read
first, and each thread has its own document. So messages to one person at the same moment do not wait for each other,
and marking a thread as read does not hold up a reply.

#### Turning notices on

Writing is off until the service environment has `NOTICE_WRITES=true`. Nothing is written for notices while a message is
saved. The two routes above work either way. Turn it on in a later change, once `server/infra/setup.sh` has run and the TTL on
`waiting.expiresAt` is active. No migration is needed. Messages from before that are not told.

No index has to be made. The list is filtered and sorted by `expiresAt` alone, inside one person’s collection, and Firestore
indexes every single field that way by itself. It would fail if someone exempted `waiting.expiresAt` from indexing.

The app has its own switch: the dot on the Library button and the **Discussions waiting for you** list are only in a build made with
`VITE_DISCUSSION_NOTICES=1`, together with `VITE_TEAM_DISCUSSION=1`. Turn writing on in the service first, then make that build.
`bun run dev:discussion` has both switched on.

Rolling back to an earlier version is safe: it leaves the documents alone, and the TTL removes each one 90 days after
its last message.

### Review of a version

A publisher asks named readers to review one published version, and each of them approves it or asks for
changes. Review is optional: a link works the same with none. Each request and each decision is checked
against the signed-in account and the link as it is in that transaction. A removed reader, another
Workspace, a stopped or expired link, and a link made again under the same id are refused.

| POST body | Who can send it |
| --- | --- |
| `{"action":"request","linkMadeAt":"…","version":2,"reviewers":["ben@acme.example","cy@acme.example"],"note":"Why"}` | The owner, or a publisher who has accepted |
| `{"action":"approve","linkMadeAt":"…","version":2,"reason":""}` | A named reviewer of that version |
| `{"action":"changes","linkMadeAt":"…","version":2,"reason":"Orders needs a backup"}` | A named reviewer of that version |
| `{"action":"replace","linkMadeAt":"…","version":2,"reviewer":"bne@acme.example","by":"ben@acme.example"}` | The owner, or the person who asked while they may publish |

Copy `linkMadeAt` from the GET into each POST. A request names 1 to 10 addresses of people who can open the
link, other than the person asking and the person who published that version: those two never count as its
reviewers. On a link open to the Workspace any address of the Workspace can be named; on a restricted one,
the owner, a named reader or a publisher who has accepted. A request is refused whole (`400 reviewers`) if one of them
cannot. The note takes up to 500 characters and may be left out.

A decision belongs to the version it names, never to a newer one: a stale tab cannot approve what was
published since, and a decision that lands at the same moment as a publish stays on the version it was about.
The service also refuses a decision where the version's numbered copy has left the history, or holds other
content than when its review was asked for (`409 none`). Asking for changes needs a reason; approving does not.
A reason takes up to 1,000 characters. A reviewer who decides again on the same version is held to their latest
decision; the earlier ones are kept. Each reviewer can decide 10 times on one version (`400 reviews-full` after that).
An account named under two addresses decides in one place only, so the other place stays open.

A mistyped reviewer can be replaced until they decide (`409 none` once they have). The new one must pass the same checks.
A reviewer of the version cannot replace another one. Each replacement is kept in `replaced`: who made it, when, and the
two addresses. Every reader of the link is told. One version keeps 20 of them (`400 reviews-full` after that).
If the person who asked can no longer publish and the owner is a reviewer, nobody can replace a reviewer of that version.
Publish again, and ask for a review of the new version.

A version is **approved** once every named reviewer's standing decision is to approve, and **changes** while
one of them asks for changes. The GET says which version is approved, by whom and when, beside the newest
published version, so the two can differ. A new version starts with no review. A reviewer who loses access is
not dropped from the review and cannot decide: the GET says so in `canOpen`, to the people who may ask for a review.
The owner can give access back, or someone else can take the place of a reviewer who had not decided. Their earlier decision stands.

Firestore keeps one document per reviewed version at `shares/<name>/reviews/<n>`, with who asked, who was
asked and every decision. It carries its link's creation time and expiry; a live renewal moves the expiry in
the publish transaction, and stopping the link deletes the reviews. Publishing after expiry starts with none, as it does for feedback. When a version's numbered copy is pruned,
its review stays and the GET says `inHistory` is false. `waitingFor` on the document lists the addresses that have not
decided yet, for `GET /reviews`. A version’s own document keeps the account that published it, so that person cannot
review it under another address. A version that does not say who published it cannot be sent for review. No answer carries an account id, only the verified
address at the time of each action.

The app has its own switch: **Version review** is in its More menu, and **Waiting for your review** in its Library, only in
a build made with `VITE_VERSION_REVIEW=1`. Turn writing on in the service first, then make that build.
`scripts/smoke-version-review.mjs` tries both together with two people. To try it by hand, run
`bun run dev:discussion` from the root. It needs no account.

#### Turning reviews on

Writing is off: every POST returns 503 `setup` until the service environment has `REVIEW_WRITES=true`. Reading works
either way. A service version from before reviews moves nothing under `reviews/` when it publishes, and leaves
the documents behind when it stops a link, so turn writing on in a later change, once:

1. this version, or a later one, serves all traffic and no earlier revision is still running, and
2. `server/infra/setup.sh` has run, the TTL on `reviews.expiresAt` is active, and the collection-group index on
   `reviews.waitingFor` is ready.

After that, do not roll back past the version that added reviews. Turn writing off or roll forward with a fix
instead; both keep the decisions that exist.

### Live sessions of a team link

Off until the service environment has `LIVE_SESSIONS=true` **and** `LIVE_FIRESTORE_DATABASE` names a Firestore database
of their own. An unfinished diagram is not kept where backups are made: the default database is backed up every day, so
sessions go nowhere but a database that has no backup schedule. With the switch on and no such database named, live
sessions stay off, the service says so when it starts, and nothing else about it changes. Until they run, `/s/<name>/live`
is a path that is not there, `GET /config` says nothing of them, and no upgrade of the service is answered at all: no
handler is registered, so the HTTP server handles the upgrade as an ordinary request and the router answers 404.

**Who is viewing.** The active owner and admitted readers see the viewer list. Multiple tabs count once per account.
Before joining, readers can turn off sharing their Firebase profile name. The service ignores names supplied in
socket messages and never sends account email addresses or IDs. Profile names are display labels only.
The browser remembers a hidden-name preference. A private connection takes precedence over another tab sharing
the same account name while both are connected. The list excludes the owner. A private reader still counts. Joining, leaving or revocation
normally appears within two five-second sweeps. The page drops an unrefreshed list after 15 seconds.

Each instance with readers writes a temporary report under `liveSessions/viewers-{uuid}` on membership changes
and about every ten seconds. It contains session-specific hashes for deduplication and shared profile names.
Each active instance queries reports for that session every five seconds. Empty rooms remove their reports.
A report stops counting after 20 seconds even if the instance died. Firestore TTL deletes leftover records
asynchronously. The list never enters link history, diagram snapshots, published versions or access lists.

The editor omits the live controls and socket code from the default build. For a live build set
`VITE_LIVE_SESSIONS=1` alongside the existing team-link settings. Before hosting that build, add the exact
`wss://` origin of `VITE_SHARE_SERVICE` to the editor's `connect-src` in the hosting policy. Keep the service
disabled until the rollout checks below are complete.

Run `bun scripts/smoke-live-view.mjs` from the repository root with Chromium and WebKit installed to exercise
the editor over real local sockets. It uses synthetic accounts and in-memory storage. No cloud settings are needed.
The reader opens a temporary, read-only canvas. The editor sends a team-safe snapshot for structural edits
and batches position changes while dragging. Leaving discards the temporary view. Publishing stays manual.

Behind them the owner of a team link shows the diagram as they are changing it to readers of the link, until they end
it. Nothing of it is a version: publishing stays its own press.

**Who.** Only the current owner may start the session, from the tab that started it. While that tab holds the session,
a second tab of the owner is refused with 4009 `taken`, and no other socket may write a frame, not even the owner's own
reader socket. A start under way when its socket goes, or is closed, comes to nothing: a session that was made by then is
ended at once, so nothing is held against the owner until a lease runs out. A start reads the link once more after its
session is made, and ends the session, by the key it was written with, where the link has changed hands or stopped
meanwhile: the watch of the link can take a moment to tell the room of a session, and until it does the room holds the
writer to the link all the same. Readers opt in themselves, with the checks opening the link makes, and are asked once
more before anything is sent to them: a reader removed while the join was under way is closed, not brought in. An
anonymous or sealed link has no session. The time the link was made (`linkMadeAt`) names the exact link, as every change
to a link does: a link made again under the id is another one, and the old session is nothing on it.

Reads and watches are reconciled by the store's own version of the link, never by which arrived first. Every read and
every delivery carries the version it saw: the document's time of update, or the time of the read where there is no
document. A socket keeps the version of the read that let it in, and a delivery is applied to it only where that
version is newer, so a delivery held up on the way cannot refuse a reader the read has just let in, while a revocation
written after the read always wins. The room keeps the newest version it has seen from either side and ignores anything
older. A socket is not admitted until the link's watch has delivered at all, within two seconds; past that the socket is
closed with 4010 `unavailable`, since nothing about the link could be checked against a watch that may be one that
never speaks.

The service checks access independently of the link listener. Every five seconds, the sweep checks whether
30 seconds have elapsed since the start of the last successful access read. Receiving a delayed update never
resets that clock. Renewing a token checks Workspace membership again even if the link has not changed.

Each active room on each instance normally needs one summary read every 30 seconds. Readers pause during
revalidation. A transient UNAVAILABLE error gets one retry within the same five-second deadline. If the read
fails or times out, sockets close before storage cleanup. A reader-only instance leaves the owner's session
running. If the sweep runs late, readers must confirm access before receiving more frames once the last
successful read is 40 seconds old. A listener that reports a removal stops delivery immediately.

A socket that has not signed in is told nothing of the link, so a missing link and an existing link behave identically
before sign-in (no messages, closed with 4001 when the sign-in window expires or the token is invalid). When the link
stops, or the room ends for any reason, only sockets that have proved who they are are told; one still signing in is
left to its own admission, which reads the link once it has signed in and answers as it would to any signed-in socket:
4004 where the link is not there.

**The socket.** `wss://<service>/s/<name>/live`, opened from a page in `ALLOWED_ORIGINS`. Anything else is refused with
403 before the handshake, since a socket has no CORS to lean on. A browser cannot put a header on a socket, so the
sign-in is the first message, within ten seconds, and no token is ever in a URL, a header, a log or a document. One
sign-in at a time: a message before the first is answered is out of turn and closes the socket (4008). A sign-in the
service fails to answer, because a read or a write did not go through just then, closes the socket at once (4010
`unavailable`) rather than leave it to the ten seconds, and whatever it had made is undone; the socket may try again.

| First message | Who | Then |
| --- | --- | --- |
| `{"type":"start","token":"<Firebase ID token>","linkMadeAt":"…"}` | The owner | `{"type":"started","session":"…"}`, or closed 4003 `forbidden`, 4004 `unknown` or 4009 `taken`. |
| `{"type":"join","token":"…","linkMadeAt":"…","session":"…"}` | A reader | `{"type":"joined","session":"…","n":<last frame>}`, then the snapshot and the changes kept after it, brought up to what was written meanwhile, or closed. `session` is optional: with it, only that session is joined. |

When the token runs out the service asks `{"type":"renew"}` and closes with 4001 a socket that does not answer
`{"type":"renew","token":"…"}` within sixty seconds, or that answers with another account's token. A renew asks Firebase
about the token, so a socket may ask five times in five seconds.

**Frames.** The owner sends `{"type":"frame","n":1,"snapshot":{…}}` first, with the whole diagram as a shared copy
carries it, then `{"type":"frame","n":2,"changes":[…]}` with what changed since the frame before, or another snapshot.
`n` counts the frames of the session one at a time: a frame sent again is `refused stale`, one that skips a number is
`refused gap`, and changes before any snapshot are `refused base`. Every frame kept is answered `{"type":"ack","n":k}`.
A refused one is not kept, so its number stays free to be sent again. The other refusals are `fast` (past fifteen frames a
second, after a burst of thirty), `size`, `shape`, `private`, and `retry`: nothing is wrong with the frame, but the
service could not write it just then, and the owner sends it again with the same number.

The service bounds a frame and looks through a snapshot for what a shared copy leaves out — `policyRecords`,
`externalLinks`, and an evidence entry with more than its `origin` and `tool` (`LIVE_PRIVATE_FIELDS` in
`src/io/liveSession.ts`) — and does not read the diagram. A change is held to its shape, below, and a frame with
anything else in it is refused whole (`shape`), so no field outside the shape, and nothing a shared copy leaves out,
can travel as a change.

| `op` | What else the change holds | What the reader does with it |
| --- | --- | --- |
| `add` | `node`: `{ id, type, name, props?, parent?, layer?, notes?, locked? }` | Draw the block. |
| `connect` | `edge`: `{ id, from, to, props?, label? }` | Draw the connection. |
| `move` | `layout`: block ids, each to `{ x, y, w, h }` | Move and resize those blocks. |
| `edit` | `node`: `{ id }` with at least one of `name`, `type`, `props`, `parent`, `layer`, `notes`, `locked`, or `edge`: `{ id }` with at least one of `props`, `label` | Change those fields and no other. |
| `delete` | `nodes`: block ids, `edges`: connection ids, or both, at least one | Remove them. |

An id is 1 to 128 characters; `name`, `label`, `notes` and `layer` are up to 2,000; `props` is any JSON object, the
pack's own, looked through for `LIVE_PRIVATE_FIELDS`. A block added live carries the fields of `add` and nothing else
it may have in the owner's diagram: `about`, `views`, `concerns` and the rest arrive with the next snapshot, which is
always the whole diagram as a shared copy carries it. This is the contract for the editor work in #1157.

Readers receive `{"type":"snapshot","session":"…","n":k,"diagram":{…}}` and
`{"type":"changes","session":"…","n":k,"changes":[…]}`. A reader keeps the last number it was sent and ignores anything
older. `{"type":"end"}` from the owner ends the session; so does its socket going, by the key it wrote with, whether or
not the room has heard of the session. Everyone is told `{"type":"ended","reason":…}` and then closed, with 4000 `ended`,
4003 `forbidden` (a reader who lost the link), 4010 `unavailable` (the service failed during the sign-in) or 1001 (the
service stopping). The reasons are `owner`, `access` (the owner lost the link, or a reader did), `link` (stopped or made
again), `expired`, `limit`, `lease`, `fault` (below) and `shutdown`. A reader that is more than 1 MiB behind on its
socket is closed with 4008 `refused`, so one slow reader holds nobody up.

**Control of the drawing.** Off by default: the owner alone writes, as above, and nothing is said of control to any socket.
With `LIVE_CONTROL=true` on the service, `GET /config` says `liveControl: true`, and the owner may let one reader write for a
while. Exactly one connection writes at any instant, and the owner takes control back whenever it chooses. Turn it on only
after the editor that understands these messages is published (#1193) and an independent access review has passed: an
editor from before it ignores every message below, so an owner running one could never take control back.

The owner starts in control, and every socket is told once who controls, as the session is when it joins:
`{"type":"control","holder":"owner","you":true,"g":0,"n":k}`. `you` is true only on the socket that holds control; `g` is the
generation of control, one more with every transfer; `n` is the last frame kept, to write on from. `g` only grows within a
session, so a `control` message no newer than the last one received says nothing new and may be ignored. An admitted reader asks
with `{"type":"request"}` and is answered `{"type":"request","id":"…","state":"pending","label":"Guest 123"}`. The owner is told
`{"type":"requests","pending":[{"id":"…","label":"…","at":"…"}]}` whenever the waiting list changes, and answers one request
with `{"type":"grant","id":"…"}` or `{"type":"decline","id":"…"}`. If a grant fails, the owner receives
`{"type":"grant-refused","id":"…"}` and the current waiting list. A list change alone never confirms a grant.
A reader whose request was declined is told
`{"type":"request","id":"…","state":"declined"}`; one that nobody answered within `LIVE_LIMITS.requestSeconds` is told
`expired`, and its request is removed by whichever instance next sweeps. A socket may have one request waiting and an
account one: a second tab of the same account is `unavailable`, as are the owner's own reader tab, a reader that holds
control, and an eleventh request while ten wait. A socket that asks again while its request waits is answered with that
request, so nothing is duplicated. A request leaves with the socket that asked.

A grant is bound to the socket that asked and to a generation. The session document records `controller: {key, label, g,
expiresAt}` and moves `controlGen` one past the last; the requester is told `{"type":"control","holder":"reader","you":true,
"label":"…","g":1,"n":k}`, every other socket the same with `you:false`, and the owner's list empties. From then only that
socket's frames are kept, and only under its generation: a reader's frame carries `g`, as
`{"type":"frame","n":k+1,"g":1,"changes":[…]}`; the owner must also send `g` after the first transfer. An identical retry of the last frame is acknowledged without a second write. Each frame is authorized in its own transaction against
the document as it is: the owner by its writer key and no `controller`, a reader by `controller.key`, `controller.g` and
the session's id. So a frame held up on the way from a socket that has lost control since is refused on whichever
instance it lands (`refused control`, nothing kept), and so is one from the same account's other tab or from an earlier
generation; two grants at once let exactly one reader write, since Firestore keeps one transaction the winner. `n` is
never reset by a transfer: the new controller is told the last frame kept and sends the next, and the service sets each
socket to write on from there. A socket that holds control is sent nothing back of what it keeps; every other socket, the
owner's included, is sent what readers are sent, so the owner's copy is current when control comes back.

With control enabled the service refuses a delta with `base` before evicting any change from the 16-frame, 64 KiB buffer. The writer resends that sequence as a full snapshot. A new writer receives all accepted changes before control.

Control returns to the owner, one more generation, on `{"type":"release"}` from the controller; on `{"type":"take"}` from
the owner at any time; when the controller's socket goes for any reason, its instance writing the return by the key and
generation it held, only where the document still names them (a reader-only instance does this as it stops or when its
watch fails, and writes nothing else); when it loses the link; and when the grant's lease runs out. That lease is
`LIVE_LIMITS.leaseSeconds`, renewed by the controller's instance every `LIVE_LIMITS.heartbeatSeconds` and with each of its
frames, as the writer's instance renews the session's, and whichever instance finds it run out returns control. A grant
whose lease has run out is never brought back: neither a renewal nor a frame after it, which returns control and is
refused. The owner may not grant while a reader holds control: it takes back first, and is told that the request still
waits. A grant or a decline for a request that is gone gives nothing and tells the owner what waits now.

Control requests and grants use a stable `Guest N` label for each connection in this session.
The viewer list handles name consent separately so a private tab never exposes a name through control.
The document holds the socket's key, that label and a hash of the account, so two tabs of one
account are told from two accounts; no account id, address or token is in it, in a message, in a snapshot or in a log,
and nothing of control is in the link, its history or the default database. The end of a session clears `controller` and
`requests` with the ring.

Delegation gives no other right. `end`, `grant`, `decline` and `take` from a reader close its socket (4008), and a frame
from a reader that never held control closes it (4003), as before. The owner's going or ending the session is unchanged,
whoever holds control. A service from before this one ignores the control fields, keeps only the owner's frames and
closes a reader's, so do not roll back while a reader holds control: end the session first. Turning `LIVE_CONTROL` off
again is a new deployment, whose old instances return what they held as they stop.

The bounds, all in `src/io/liveSession.ts` and measured in bytes of UTF-8: fifteen frames a second after a burst of
thirty; changes of 32 KiB and 100 entries at most; a message of `SHARE_MAX_BYTES` and 4 KiB at most, cut into 64 text
frames at most; a session of fifty-five minutes and 30,000 frames; 100 readers on one link on one instance; 500 sockets
on an instance; 10 requests for control waiting at once, each good for 60 seconds; and a grant of control good for the
session's own lease, 90 seconds.

**What is kept, and where.** Sessions live in the database `LIVE_FIRESTORE_DATABASE` names and nowhere else; links,
their history, decisions and discussions stay in the default database, and neither is ever asked for the other.
`liveSessions/{name}` is the session: its id, the link's time and owner, the writer's key, the number of the last frame,
how many there were, the last sixteen frames of changes within 64 KiB as one JSON string, whether a snapshot was asked
for, how it ended, and `expiresAt`. `liveSessions/{name}:base` is the snapshot, when there is one. No token is kept.
A session never writes a link, a version, a decision or a discussion, and `deleteTeam` knows nothing of the collection:
a stopped link ends its session by the watch below, and the TTL takes the documents.

**Across instances.** Each instance with a socket on a link watches two documents: the link and the session. So a frame
kept by the owner's instance reaches readers on any other, and a reader removed, an owner changed or a link stopped is
seen at once by every instance holding one of its sockets. A Firestore listener cannot ask for some of a document's
fields, so each watch delivers the whole document. For the session that is why the snapshot is a document of its own:
the watched document stays small, and a snapshot is read once per snapshot per instance, whatever the readers. For the
link it means each change of a link, a publish or a change of access, is one read of the whole link document on every
instance holding a socket on it, and no frame reads the link. A reader that joins late, or an instance whose watch
skipped a delivery, is brought up to date by the kept changes; where they no longer reach back, the instance sets
`wantBase` on the session and the owner's instance asks the owner for a snapshot
(`{"type":"snapshot-please","after":k}`).

A watch that fails for good delivers nothing more, and what it last said is worth nothing after that. So an instance
whose watch of a link or a session is lost ends the rooms that watched it, telling every socket `fault`, rather than go
on delivering to people it can no longer vouch for. What it writes is another matter. An instance that holds the writer
ends its session, and writes the end. An instance that holds only readers writes nothing: the session is another
instance's to write, and this instance's trouble is no word against it. Its readers are told and let go, and the session
goes on where it is written. The same holds for an instance stopping: the sessions it writes end with it (`shutdown`),
and the readers it holds are let go, while the session they were reading goes on.

**Lease.** The writer's instance moves `expiresAt` forward every thirty seconds, and with every frame. A lease that has
run out is not brought back: neither a renewal nor a frame after it revives the session, and a frame after it ends the
session (`lease`) in the frame's own transaction, which removes the snapshot too. Whichever instance notices a lease
that has run out ends the session, under the condition, written in the store, that it has run out still: a renewal that
landed meanwhile is not undone on the word of what that instance last heard, and the owner may start another session
only once the lease has truly gone. A session ends by its minutes or frames at `limit`, the snapshot removed in the same
transaction as the end.

**Cost.** A join is one token check, the session and snapshot in one round trip, a final session read, two reads of the link
to ask again who may open it, and the two watches per link per instance. A frame is one transaction on the writer's
instance (one read, one write) and one listener delivery on each other instance. Besides these, each room with a socket
in it costs one read of the link's access per instance every thirty seconds, as above. Measured on the emulator with
two instances and forty frames: 3 ms at the median and at the 95th percentile from the owner's socket to a reader on the
other instance, exactly one delivery per frame on the reader's instance, and no read of the snapshot after the join. The
emulator is one machine; production adds Firestore's round trip, which is to be measured before any rollout.

`server/src/live/ws.ts` is the WebSocket server. It implements the RFC 6455
handshake and framing with every client frame masked, text only, within a bound and within 64 fragments,
behind `LiveTransport`, so a library could take its place without the sessions changing.

#### Turning live sessions on

Off by default, and nothing below has been done. Each is a maintainer's step, after an independent access review.

1. **A database of their own, with nothing kept.** Make it (`gcloud firestore databases create --database=live-sessions --location="$REGION" --project "$PROJECT_ID"`), make no backup schedule and no point-in-time recovery on it, and apply the deny-all rules to it as to the default database. The default database's daily backups (#1146) then cannot hold a session. Make the TTL that removes ended sessions a day later, on that database: `gcloud firestore fields ttls update expiresAt --collection-group=liveSessions --enable-ttl --database=live-sessions --project "$PROJECT_ID"`. `setup.sh` makes neither.
2. **Both settings, on the running service:** `gcloud run services update "$SERVICE" --project "$PROJECT_ID" --region "$REGION" --update-env-vars LIVE_SESSIONS=true,LIVE_FIRESTORE_DATABASE=live-sessions`. With only the first, the service starts with live sessions off and says why. `setup.sh` replaces the environment list when it deploys, so set both again after a run of it.
3. **Timeout.** Cloud Run carries WebSockets and ends every request at its timeout, sixty minutes at the most. Confirm the service's timeout is at least the sixty minutes: a session is capped at fifty-five, and a socket cut by the platform ends its session, after which the owner starts another.
4. **Concurrency.** Every socket is one request against the instance's concurrency, 80 by default, shared with every other request that instance takes. The service holds 100 readers per link per instance, which the platform's bound makes moot until it is raised; decide the bound for the revision that carries live sessions (`--concurrency`, up to 1,000) with the instance's memory, 256 MiB, in mind: a session holds at most a snapshot and 64 KiB of changes per reader.
5. **Latency and cost, measured where it runs.** Before the switch is set for anyone, run one owner and a reader on a staging deployment with the real Firestore and record the time from a frame sent to a frame received, and the reads and writes per frame. The service's own bound is fifteen frames a second, so a session of fifty-five minutes is at most 49,500 writes on the writer's instance and as many reads on each other, besides a read of the link on each of its changes; check these against the project's quota for writes per document and for simultaneous listeners.

With both settings on, `GET /config` says `liveSessions: true`, and `GET /s/<name>/live` answers anyone who may open the
link with `{"live":{"session":"…","startedAt":"…","n":k}}` or `{"live":null}`. Turning it off again is a new deployment:
an old instance ends its sockets as it stops (`shutdown`), a new one answers no upgrade, and the TTL removes what is
left. Rolling back to a service from before this one is safe: it never reads the collection or the database.

`LIVE_CONTROL` is a setting of its own on top of these, off by default and `GET /config` says `liveControl: true` only with
it: `gcloud run services update "$SERVICE" --project "$PROJECT_ID" --region "$REGION" --update-env-vars LIVE_CONTROL=true`.
Before setting it, the editor that understands control of the drawing must be published (#1193), with the browser walk of
#1194 run against it and an independent access review passed, since an editor from before cannot take control back.

### Private Slack notification of a review

A publisher who has asked for the review of a version can tell one of its reviewers privately in Slack. Nothing is
sent without that press. Sruja sends no email and never posts the card to a channel.
The card links to the exact version with `#s=<id>&v=<version>&m=<linkMadeAt>`. By default it excludes diagram data, notes and addresses.
With the [preview pilot](../docs/sharing-deploy.md#private-slack-diagram-previews) enabled, a sender may add
`"preview": true` to one notify request. The service renders a PNG from the retained version in the claim.
With both `"preview": true` and `"animated": true`, the same gate and file scope allow a
short GIF instead. It shows an illustrative projection of entry blocks and connections and
links to an interactive read-only overview. The GIF omits group names and edge captions.
The preview uses the native light SVG exporter and bundled font for the entry diagram. It shows
block and group names, icons, outlines, positions, routes and connection labels, including labels derived
from interactions and protocols. An opens marker shows when a block links to another diagram.
The exporter may shorten text. Canvas notes, property summaries,
evidence, comments and nested diagrams stay out of the image. Install root dependencies as well as
server dependencies before running preview tests. The service image bundles the exporter at build time.
The service rechecks the claim and retained content before transferring bytes, completing the file and posting.
It creates no public URL. Slack can retain uploaded content independently of link access and message delivery.
[Optional actions](../docs/sharing-deploy.md#the-slack-app-for-private-review-notifications-optional) require an assigned reviewer to enable that version in Sruja with a fresh Google session. The signed-in reviewer posts `{"action":"slack-actions","version":1,"linkMadeAt":"…","enable":true}` to the review route. Send false to disable. This is separate from the chat channels above, which are told of every publish.

**The Slack app.** Make one Slack app with a bot token and these three scopes for the default link-only setup.

| Scope | What it is for |
| --- | --- |
| `chat:write` | `chat.postMessage` with the user's id as the channel: one direct message. No `im:write` is needed. |
| `users:read.email` | `users.lookupByEmail`: find the Slack user whose address is the one the review names. |
| `users:read` | Nothing of its own. Slack's page for `users:read.email` says that scope *must be requested at the same time as* `users:read`, so it is asked for with it. |

`users:read` on its own would let an app list the people of a workspace (`users.list`, `users.info`) and their
presence. Sruja never calls a method of it: the service uses the code exchange,
`users.lookupByEmail`, `chat.postMessage` and optionally `views.open`. Tests pin those addresses. A workspace admin who reads the install
screen will see *View people in a workspace* beside the two permissions the feature needs; that is the cost of the address
lookup, and the owner should know it before connecting. The list of scopes is written as Slack's guidance writes it,
comma-separated, and the scopes Slack says it granted are kept with the installation. The hosted service requires exactly those three scopes by default.
With `SLACK_PREVIEWS=true`, new installations also require `files:write` for
`files.getUploadURLExternal` and `files.completeUploadExternal`. Existing three-scope grants stay link-only.

**Installation.** A maintainer pairs each invited Google Workspace domain with one Slack team ID.
Only the link owner can choose **Connect Slack**. The service records a ten-minute state bound to
that link, owner and team. The callback checks the state and redirects to the editor fragment.
The editor clears the fragment and finishes from the signed-in owner's session. The service claims
the state once, exchanges the code and checks the app ID, workspace, scopes and installer's Slack
user ID against the full member found by verified work email. A second owner can choose **Use workspace**
to connect another link. The service verifies their membership and rechecks the installation and
ownership in the transaction that connects the link. Disconnecting or transferring the link clears
its binding and any pending connection.

**Workspace isolation.** An installation belongs to one Slack workspace, as Slack said at the install, and a notice goes
nowhere but there. At every notice the person is found again in that workspace by the address the review names, and
refused unless the user Slack returns has a `U…` or `W…` id, states that exact `team_id`, is a full member, not a bot,
not deactivated, and holds exactly that address. An app installed across an organisation is refused for a user of
another team or one missing `team_id`. A guest (`is_restricted` or `is_ultra_restricted`), an address Slack does not
hold, and a display name are never stood for a reviewer. No access is granted by any of this: who may open the link is
unchanged.

**Recheck before delivery.** The claim is made in the transaction that read the link as it is, and refuses whole where the
sender may no longer publish, the link was made again under the id, the installation belongs to another owner, the
review has ended, the version's copy left the history, the address is no longer a reviewer, the reviewer has decided, or
the reviewer can no longer open the link. Immediately before posting (after `users.lookupByEmail` returns), the service
rechecks the claim, installation, workspace, generation, review, decision and access in a transaction; a tiny window
remains once a message is handed to Slack.

**Retries and limits.** A notice is keyed by workspace, link creation, version, recipient and assignment generation (how
many times that address has been put in its place by a replacement), and each claim carries a random `claimId` and its
installation `id`. Settlement and revocation act only on the matching claim, generation, installation and workspace. The
claim is kept before anything is sent, and per-workspace history (`notifiedByWorkspace`) preserves deduplication even if
the owner disconnects, connects another workspace, and reconnects to the first. A retry of a notice Slack confirmed, or
did not confirm, is answered with what became of the first and sends nothing again. A retry of one Slack refused outright,
or cut off for rate, may send: Slack said nothing was posted. A reviewer who is replaced and put back is a new assignment,
and is told again. One message a second to a channel is Slack's own limit, and each request delivers at most one message.
Only an explicit `invalid_blocks` rejection of a preview card allows a second attempt with just the link and actions.
An upload error can fall back directly because uploading alone sends no message. For message delivery, a 429 is answered with `slack-limited` and nothing is posted.

**What is kept.** The service encrypts the token using AES-GCM with a fresh IV and authenticates
the app, domain, team, installation ID and expiry. The `slackWorkspaces` document expires after
30 days. Each link keeps workspace metadata and a reference in `slack`, plus `slackPending` during
connection. The review stores notice outcomes. Disconnecting one link preserves other links.
A signed uninstall or bot revocation replaces the credential with a short-lived timestamp to reject
outstanding callbacks. Reinstalling creates a new ID so other links require fresh opt-in.
The hosted service ignores any old per-link tokens. Revoke and remove those before migration.

#### Turning Slack notifications on

Follow the [pilot setup and rollback](../docs/sharing-deploy.md#the-slack-app-for-private-review-notifications-optional).
The service requires configured secrets, an invited domain, review writes and a separate send switch.
The signed events endpoint stays available while sending is paused and the pilot configuration remains.
An independent access review and maintainer approval are required before rollout.

## Snapshot errors

| When | It answers |
| --- | --- |
| More is sent than one share may hold (512 kB). | 413, and keeps nothing. Beyond that nothing is read, whatever the sender says is coming. |
| The caller supplies a missing or incorrect edit credential without owner authorization. | 400 or 403. |
| What is put is not shaped as a sealed diagram: it does not start as one, or is too short to hold one. | 400, and keeps nothing. |
| A browser on a page that was not named in `ALLOWED_ORIGINS` writes to it. | 403. |
| More than 20 shares are made from one address in a minute. A stretch of the newer addresses counts as one, since one connection is given a whole stretch. | 429. |
| More than 1500 team read requests are made from one account in a minute: opens, the head, history, versions, access, watching, the watching list and the scan projections. | 429. |
| The proof of a person is missing or does not hold, where a check is set up. | 403. |
| Only half of a check is set up. | 503, rather than keep with no check. |
| No check is set up, and a page that is not on this machine is allowed to write to it. | 503, the same. Without a check it keeps only for this machine. |
| A share is asked for after its year ran out. | 404, and the share is taken away. |

The service stores a digest of the edit credential. A share is given a new year each time it is
replaced. The bucket is never public; only the Cloud Run service account can read or write it.

## Run it from here

Use the Bun version in the repository’s `.bun-version` file and the Firestore emulator for the limiter tests (`gcloud emulators firestore start`).

```sh
bun install --frozen-lockfile
FIRESTORE_EMULATOR_HOST=127.0.0.1:8081 bun run test
```

To run the service itself on this machine, name a bucket and the pages the app is served from. Turnstile's test pair
always holds and works on `localhost`: its site key is `1x00000000000000000000AA` and its secret key
`1x0000000000000000000000000000000AA`. Without the two keys the service keeps a share only where every page named in
`ALLOWED_ORIGINS` is on this machine.

```sh
export BUCKET=my-local-or-test-bucket
export ALLOWED_ORIGINS=http://localhost:5173
export SHARE_DAYS=365
export TURNSTILE_SITE_KEY=1x00000000000000000000AA
export TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
export TURNSTILE_HOSTNAME=example.com        # optional: the test pair always reports example.com
bun run dev                                 # http://localhost:8080
```

From the repository root, `bun run dev:share` starts the same service with watch mode. In another terminal, start the editor with the service address.

```sh
VITE_SHARE_SERVICE=http://localhost:8080 bun run dev      # from the root
```

Then **More → Share** offers a link.

### As a container

The image is built from the repository root, because the service and the card import shared `src/` files, and
the Slack preview bundles the editor's exporter with the dependencies named in the root `bun.lock`:

```sh
docker build -f server/Dockerfile -t sruja-share .
docker run --rm -p 8080:8080 \
  -e BUCKET=my-local-or-test-bucket \
  -e ALLOWED_ORIGINS=http://localhost:5173 \
  -e SHARE_DAYS=365 \
  -e TURNSTILE_SITE_KEY=1x00000000000000000000AA \
  -e TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA \
  sruja-share
```

## Put it out

The owner-only steps, with the exact commands, are in
[`docs/sharing-deploy.md`](../docs/sharing-deploy.md). In short: one GCP project, one region for Cloud Run, the bucket
and Firestore, a private bucket with a lifecycle rule that deletes each share after its year, a service account with
access to that bucket alone, the Turnstile secret in Secret Manager, and a GitHub Actions deploy that uses Workload
Identity Federation and no stored keys. The Cloud Run service is serverless: it scales to zero when no one is sharing,
and is capped at five instances.

## What it costs

Nothing at the scale this is meant for. Cloud Run scales to zero when idle. A diagram of forty blocks is a share of
15 kB; the bucket holds those shares and nothing else.
