# Accounts and team-only sharing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. The spec is approved; do not reopen its decisions unless a task finds them impossible.

**Goal:** Add Firebase accounts, "My links" on every device, and team-only links the server can read. Anonymous encrypted links stay exactly as they are.

**Why:** The owner approved [docs/spec/18-accounts-and-team-sharing.md](../spec/18-accounts-and-team-sharing.md) on 14 December 2026. Phase 1 put the same share service on Cloud Run. Phase 2 grows it into account-based sharing so comments, server-side review and search can follow on the same platform.

**Architecture (Phase 2):** Firebase Auth (Google provider) for identity; `firebase-admin` on Cloud Run verifies ID tokens. A verified Google `hd` claim is copied into a Firebase custom claim at `POST /me/session` (chosen below over an Auth blocking function), on the caller’s own Firebase user only. Team actions require an `auth_time` within 7 days so a long-lived refresh token cannot keep a leaver on their old team’s links. Firestore `shares/{id}` holds ownership and team metadata; team bodies are stored server-readable. Anonymous sealed bytes stay in Cloud Storage under `s/<id>`. The wire protocol grows, it does not break: existing anonymous `PUT`/`GET`/`DELETE`/`/config` stay byte-for-byte the same.

**Tech stack:** Firebase Auth + `firebase-admin`, existing Cloud Run / Cloud Storage / Firestore stack, Vitest, the Firestore emulator and the Firebase Auth emulator for tests.

**Read first:** `docs/spec/18-accounts-and-team-sharing.md` (approved), `server/src/service.ts`, `server/src/firestoreLimiter.ts`, `src/io/share.ts`, `src/io/files/googleAuth.ts`, `docs/security/share-links.md`, `docs/decisions.md#sharing`.

## Global constraints

- **Do not break anonymous sharing.** Paths, headers (`X-Sruja-Edit`, `X-Sruja-Proof`), status codes, error words (`name`, `word`, `origin`, `proof`, `setup`, `size`, `often`, `none`, `empty`, `shape`, `unknown`) and the `/config` reply stay compatible. `src/io/share.ts` keeps working with no `Authorization` header.
- **Trust `hd`, never the email suffix.** The domain of a team link comes only from Google's verified hosted-domain claim, copied into a Firebase custom claim. Personal Gmail accounts can own anonymous links and cannot make team links.
- **Team bodies are server-readable by design.** The UI must say so where the link is made and in the security page. Anonymous seals stay unreadable to the server.
- **Turnstile only on anonymous uploads.** A signed-in owner or team action is guarded by the Firebase ID token. The 20-a-minute limit still applies to every upload, counted by user id when signed in, else by address.
- **Firestore clients cannot write.** Only the Cloud Run service account writes. Security rules deny all direct client access.
- **No service-account JSON keys.** Same as Phase 1. Firebase config is public; secrets stay in Secret Manager.
- `npm run check` stays green after every task, and `cd server && npm test` passes.
- Commit messages: `feat: …` / `fix: …` / `docs: …`, one sentence in plain words.

## Owner-only steps (the agent writes the exact commands into `docs/sharing-deploy.md`)

- [ ] In the same GCP project, turn on Firebase Auth (Google provider) and add the app's domains (`sruja.ai`, `localhost`).
- [ ] Create a Firebase web app; put its public config in the build as `VITE_FIREBASE_*`.
- [ ] Store nothing new in Secret Manager except whatever `POST /me/session` needs beyond Application Default Credentials.
- [ ] Run the extended smoke script against the deployed service.

---

## Phase 2 tasks

### Task 1: Firebase session and the `hd` claim

**Files:** `server/src/session.ts`, `server/src/session.test.ts`, `server/src/main.ts`

- [ ] Implement `POST /me/session` on the share service. Both tokens are required and are **not** the same thing:
  - `Authorization: Bearer <Firebase ID token>` — who is calling. Come from the **Firebase** sign-in (separate from Drive's Google sign-in in spec 18 §1). The app calls this endpoint immediately after the Firebase popup returns, so the Google credential is still in hand.
  - Body: `{ "googleIdToken": "<Google ID token>" }` from `GoogleAuthProvider.credentialFromResult(result).idToken` — **not** a Drive access token (the Drive client never gets an ID token).
  - Verify the Google ID token with `google-auth-library` against Google's JWKS. Audience is the OAuth client id of **Firebase's Google provider**, not the Drive client id.
  - Check that the caller's Google provider id (`providerData[].uid` on the Firebase user) equals the Google token's `sub`. **Never match by email. Never create users** — Firebase sign-in has already created them.
  - Copy `hd` from the **verified** Google token only into a Firebase custom claim `{ hd: string }` / `{}` on **that caller**.
  - Answer `{ "uid": "…", "hd": "example.com" | null }` or an error word (`word` for a bad or mismatched token).
- [ ] **After the call, the app must refresh the Firebase ID token** (`getIdToken(true)`), because `setCustomUserClaims` only appears in the **next** token. Without that refresh, the first team action right after sign-in is refused. Task 5 wires this; Task 7's smoke covers it.
- [ ] **Why not an Auth blocking function.** Blocking functions need a second Cloud Functions product and another deploy path. `POST /me/session` lives on the service we already run, is testable in CI, and also only runs at sign-in — so it does not avoid a stale `hd` either. Stale claims are handled by the `auth_time` check in Task 2, not by the choice of hook.
- [ ] Unit-test with a fake verifier and a fake Admin Auth: `hd` copied onto the caller only; a Google `sub` that is not the caller's `providerData.uid` is refused; a personal account gets no `hd`; a tampered token is refused; a missing Firebase bearer is refused.

**Done when:** a signed-in Google Workspace user has `hd` on their Firebase user; a personal Gmail user does not; no code path matches by email or creates a user.

### Task 2: Signed-in identity in `answer()`

**Files:** `server/src/service.ts`, `server/src/service.test.ts`

- [ ] Add to `Env`: `verifyFirebase?(token: string): Promise<{ uid: string; hd?: string; authTime?: number } | null>`.
- [ ] On PUT/DELETE, if `Authorization: Bearer <Firebase ID token>` is present and `verifyFirebase` is set, treat the caller as that user. Fail closed (401 `word`) when the token is present but does not verify.
- [ ] **Team reads and writes need a fresh sign-in.** A Firebase refresh token keeps minting ID tokens with the old `hd` for as long as the session lasts; Google does not tell us the Workspace account was suspended. For `mode: 'team'` (create, open, update, stop) require `auth_time` within **7 days**. Older answers 401 `word` so the app asks them to sign in again, which re-runs `POST /me/session`. Anonymous `mode: 'link'` does not need this.
- [ ] Rate limit: key is `uid:<uid>` when signed in, else the current address. Same 20/minute.
- [ ] Turnstile: required only when the upload is **not** from a verified Firebase user. DELETE by word stays allowed without Turnstile (as today). A signed-in owner replace/stop does not need Turnstile.
- [ ] Keep every existing anonymous behaviour and test green with no change to what they expect (add `verifyFirebase` on the fakes where needed). Test an old `auth_time` is refused on a team action.

### Task 3: Firestore `shares/{id}`

**Files:** `server/src/shareRecords.ts`, `server/src/shareRecords.test.ts`, `server/infra/setup.sh`

- [ ] Document shape (as approved): `{ ownerUid, mode: 'link'|'team', title, teamDomain?, days?, wordDigest?, blobName?, createdAt, updatedAt, expiresAt }`.
  - `mode: 'link'`: metadata only; sealed bytes stay in Cloud Storage under `s/<id>`; `wordDigest` remains for anonymous replace/stop.
  - `mode: 'team'`: the diagram JSON is stored in the document (or a subcollection) and the server can read it. No key in the link.
- [ ] Lifecycle: set `expiresAt` as a Timestamp (same TTL lesson as the limiter). Anonymous objects still use the bucket lifecycle.
- [ ] Writes only through the service. No client SDK writes.
- [ ] Tests against the Firestore emulator (skip without `FIRESTORE_EMULATOR_HOST`).

### Task 4: Team create, open, update, stop

**Files:** `server/src/service.ts` (routes), `server/src/service.test.ts`

- [ ] `PUT /s/<id>` with `Authorization` and `Content-Type: application/json` body `{ title, teamDomain?, days?, diagram }` and **no** `X-Sruja-Edit`:
  - Requires a verified Firebase user with `hd`. Personal accounts get 403 `origin` (reuse a word the app already knows) or a new word `team` — **prefer a new error word `team`** and say so in the protocol file so the app can explain it.
  - `teamDomain` is forced to the caller's `hd`. A body that names another domain is refused.
  - `days` is 30, 90 or 365; default 90. Every update resets `expiresAt`.
  - Response `{ id, expiresAt, mode: 'team' }`.
- [ ] `GET /s/<id>`:
  - Anonymous or `mode: 'link'`: today's sealed bytes, unchanged.
  - `mode: 'team'`: requires `Authorization`; `hd` must equal `teamDomain`. Else 401 `word`. Body is the diagram JSON with `Content-Type: application/json` and `Cache-Control: no-store`.
- [ ] `DELETE /s/<id>` with Firebase token: owner only (uid match) for both modes. The word path continues for `mode: 'link'`.
- [ ] Wire protocol file (`src/io/shareProtocol.ts`) documents `team` and the team routes. The app side in `src/io/share.ts` is extended, not rewritten.

### Task 5: My links and the app UI

**Files:** `src/io/share.ts` (extend), `src/state/sharing.ts` (or equivalent), `src/panels/ShareDialog.tsx`, `src/panels/MyLinks*.tsx`, `src/io/firebaseAuth.ts`

- [ ] Firebase Auth (Google provider) **beside** Drive's GIS token client. No shared token store. "No tokens stored" for Drive stays true.
- [ ] Right after the Firebase popup returns, call `POST /me/session` with the Google ID token from `GoogleAuthProvider.credentialFromResult(result)`, then `getIdToken(true)` so the new `hd` claim is in the token the app sends. Without that refresh the first team action is refused.
- [ ] Share sheet: two modes, with the approved wording:
  - **Anyone with the link** — encrypted before it leaves this browser. We cannot read it.
  - **Only my team** — stored so signed-in teammates can open it. We can read it.
- [ ] Team mode UI: title, lifetime 30/90/365 (default 90), domain shown as the signed-in user's Workspace domain (not editable). Personal accounts: team mode disabled with the approved explanation.
- [ ] **My links**: list of signed-in user's shares (mode, title, updated, expires), on every device. Actions: open, update, stop, copy link. Anonymous notes under `sruja:shares` stay as they are.
- [ ] Opening a team link: sign-in gate, then fetch with the Firebase token. No `k=` in the hash.
- [ ] Tests: share sheet modes, My links list, team open 401→sign-in→200, personal-account refusal.

### Task 6: Privacy and security wording

**Files:** `docs/security/share-links.md`, `docs/decisions.md#sharing`, `src/panels/ShareDialog.tsx` copy

- [ ] Security page: new **Team links** section — what the server can read, that `hd` is checked from Google's token and never from an email suffix, that a team link is not encrypted, that the owner can stop it, and that team actions need a sign-in newer than 7 days so someone who left the company loses access when their session ends (and is asked to sign in again before any team action).
- [ ] Decisions: dated entry for 14 December Phase 2 (Firebase beside Drive; `hd` custom claim via `POST /me/session`; 90-day team links; Turnstile on anonymous only).
- [ ] Share sheet privacy line becomes the approved sentence pair (anonymous vs team).

### Task 7: Deploy, smoke, and docs

**Files:** `server/infra/setup.sh`, `.github/workflows/deploy-share.yml`, `server/scripts/smoke.ts`, `docs/sharing-deploy.md`

- [ ] `setup.sh`: enable Identity Toolkit; nothing else new if ADC is enough for `firebase-admin`.
- [ ] Deploy workflow unchanged in shape; confirm the image still has `firebase-admin`.
- [ ] Smoke script:
  - Existing checks stay.
  - `POST /me/session` with a bad token → 400/401.
  - Team PUT without token → 401 `word`.
  - Team GET without token → 401 `word`.
  - Team GET with a token whose `hd` is another domain → 401 `word`.
  - Team GET with the owner's `hd` → 200 JSON (needs a real test account in the smoke run; otherwise mark those cases as "needs a person").
- [ ] `docs/sharing-deploy.md`: Firebase web app, allowed domains, GitHub variable `VITE_FIREBASE_*`, and the session endpoint's role in signing in.
- [ ] Update the sharing row in `docs/build-status.md` and README.

**Phase 2 done when:** a person can sign in, make a team link for their own Workspace domain, open it on another device, see it under My links, stop it, and still make a fully encrypted anonymous link exactly as today; smoke holds; the security page says what the server can read.

---

## Out of scope (later)

- Google Groups as team membership.
- Comments and server-side review (spec 15) on team links.
- Search across My links.
- Per-person sharing by email.
- Switching the bot check to Firebase App Check.
