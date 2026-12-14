# Sharing on GCP Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking. Do Phase 1 fully before starting Phase 2. Phase 2 starts with writing its spec, not code.

**Goal:** Move the share-link service from Cloudflare (Worker + R2) to Google Cloud (Cloud Run + Cloud Storage + Firestore). Then grow it into account-based sharing with Firebase, on the same platform.

**Why:** The owner decided on 14 December to run sharing on GCP for the long term. Accounts, "my links" on every device, team-only links, comments and server-side review all need a database and sign-in. Firebase gives those on the same platform. The Cloudflare service was built but **never deployed**, so there is no data to migrate and no live link to keep working.

**Architecture (Phase 1):** The service logic in `worker/src/service.ts` is already written against the web `Request`/`Response` API and a small `ObjectStore` interface. Keep that logic. Move it to a new `server/` package, swap in a Cloud Storage `ObjectStore` and a Firestore rate limiter, and run it on Cloud Run behind a small Node HTTP adapter. The wire protocol (`src/io/shareProtocol.ts`), the browser-side encryption and the `#s=<id>&k=<key>` link format stay exactly the same. **The app needs no code change in Phase 1.** Only the build variable `VITE_SHARE_SERVICE` points to the new address.

**Tech stack:** Node 24 (runs `.ts` directly, as `scripts/` already does), TypeScript, `@google-cloud/storage`, `@google-cloud/firestore`, Vitest, Docker, Cloud Run, Secret Manager, GitHub Actions with Workload Identity Federation.

**Read first:** `worker/src/service.ts`, `worker/src/service.test.ts`, `worker/README.md`, `src/io/shareProtocol.ts`, `src/io/share.ts`, `docs/decisions.md#sharing`, `docs/security/share-links.md`, `docs/sharing-deploy.md`, `CONTRIBUTING.md`.

## Global constraints

- **Do not change the wire protocol.** Paths, headers (`X-Sruja-Edit`, `X-Sruja-Proof`), status codes, error words (`name`, `word`, `origin`, `proof`, `setup`, `size`, `often`, `none`, `empty`, `shape`, `unknown`) and the `/config` reply stay byte-for-byte compatible. `src/io/share.ts` must work unchanged against the new server.
- **Keep every protection from the security review** (`docs/security/share-links.md`): origin allow-list, 512 kB cap read in pieces, seal-shape check, word checked before the Turnstile check, Turnstile required unless every allowed origin is on this machine, IPv6 counted per /64, downloads as `application/octet-stream` + `Content-Disposition: attachment` + `X-Content-Type-Options: nosniff`.
- **The bucket is never public.** Uniform bucket-level access, public-access prevention enforced. Only the Cloud Run service account can read or write it.
- **No service-account JSON keys anywhere.** Cloud Run uses its attached service account; GitHub Actions uses Workload Identity Federation.
- **No secrets in the repository.** The Turnstile secret lives in Secret Manager.
- The app's own `package.json` gets no new dependency. GCP libraries go in `server/package.json` only.
- `npm run check` stays green after every task, and the server's own tests pass (`cd server && npm test`).
- Commit messages follow the repository's style: `feat: …` / `fix: …` / `docs: …`, one sentence in plain words.

## Owner-only steps (a person must do these; the agent writes the commands into `docs/sharing-deploy.md`)

- [ ] Create or choose a GCP project and turn on billing.
- [ ] Pick **one region** for Cloud Run, the bucket and Firestore (all three in the same region).
- [ ] Turn on APIs: Cloud Run, Cloud Storage, Firestore, Secret Manager, Artifact Registry, IAM Credentials.
- [ ] Create the Turnstile widget for `sruja-ai.github.io` (Turnstile works off Cloudflare too) and put the secret key in Secret Manager.
- [ ] Set up Workload Identity Federation for the GitHub repository, and set the repository variables the deploy workflow names.
- [ ] Optional: map a custom domain to the Cloud Run service. Otherwise use the `run.app` address.
- [ ] Set the repository variable `SHARE_SERVICE_URL` to the service address. Share then appears in the app on the next build.

---

## Phase 1: the same service, on GCP

### Task 1: Make the service logic platform-neutral

**Files:** `worker/src/service.ts` → `server/src/service.ts`, `worker/src/service.test.ts` → `server/src/service.test.ts`

- [x] Move the two files with `git mv` so history follows them.
- [x] Replace the Cloudflare-only parts of `Env` with neutral ones:
  - `SHARES: ObjectStore`: keep the interface as it is.
  - `UPLOADS?: { limit(options: { key: string }): Promise<{ success: boolean }> }`: keep the shape. Firestore implements it in Task 3.
  - Add `clientAddress(request: Request): string` to `Env`. Remove the direct read of `CF-Connecting-IP` from `answer()`.
- [x] Keep `answer(request, env, now)` otherwise unchanged.
- [x] Update the tests' fake `Env` to provide `clientAddress`. Every existing test must still pass with no change to what it expects.

**Done when:** `answer()` has no Cloudflare names in it, and the whole moved test suite is green.

### Task 2: Cloud Storage `ObjectStore`

**Files:** `server/src/gcsStore.ts`, `server/src/gcsStore.test.ts`

- [x] Implement `ObjectStore` over one bucket with `@google-cloud/storage`:
  - `put(key, bytes, { customMetadata })`: `file.save(Buffer.from(bytes), { resumable: false, contentType: 'application/octet-stream', metadata: { metadata: customMetadata, customTime: <now as ISO> } })`. `customTime` feeds the bucket's lifecycle rule.
  - `head(key)`: `file.getMetadata()`. Return `{ customMetadata: metadata.metadata ?? {} }`, or `null` on 404.
  - `get(key)`: metadata plus `file.download()`. Return `null` on 404.
  - `delete(key)`: `file.delete({ ignoreNotFound: true })`.
- [x] Objects are stored under `s/<id>`, never at the bucket root, so other prefixes stay free for Phase 2.
- [x] Unit-test with a fake `Bucket`/`File` (404 handling, metadata round-trip, `customTime` set on every put). Don't call real GCS in unit tests.

### Task 3: Firestore upload limiter

**Files:** `server/src/firestoreLimiter.ts`, `server/src/firestoreLimiter.test.ts`

- [x] Keep the current rule: **20 shares per minute per address** (the address is already reduced to /64 for IPv6 by `counted()`).
- [x] One document per address per minute: `uploadCounts/{sha256(address)}-{minute}`. Hash the address so no raw IP is stored. Use a transaction to increment and compare against the limit. Set an `expireAt` field 2 minutes ahead.
- [x] If Firestore errors, **allow the upload** and log it. Turnstile still guards writes, and a limiter outage must not stop sharing.
- [x] Test against the Firestore emulator (`gcloud emulators firestore start`, or `firebase emulators:start --only firestore`). Skip the test when `FIRESTORE_EMULATOR_HOST` is not set, and say so in the test name.

### Task 4: Node HTTP adapter and entry point

**Files:** `server/src/main.ts`, `server/src/nodeAdapter.ts`, `server/src/nodeAdapter.test.ts`, `server/package.json`, `server/tsconfig.json`

- [x] `nodeAdapter.ts`: turn a Node `IncomingMessage` into a web `Request` (`body: Readable.toWeb(req)`, `duplex: 'half'`; no body for GET/HEAD/OPTIONS). Write the `Response` back by streaming its body. About 40 lines, no framework.
- [x] `clientAddress`: on Cloud Run, take the **right-most** entry of `X-Forwarded-For`. Google's front end appends the real client address there, and anything earlier can be set by the caller. Note in a comment that this has to be checked on the deployed service (Task 7).
- [x] `main.ts` reads config from the environment: `BUCKET`, `ALLOWED_ORIGINS`, `SHARE_DAYS`, `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` (from Secret Manager), and `PORT` (set by Cloud Run). If it is missing `BUCKET`, exit with a clear message.
- [x] Add `GET /healthz` → 200 `ok`, handled in `main.ts` before `answer()`.
- [x] Graceful shutdown on `SIGTERM`.
- [x] `server/package.json` scripts: `dev` (local, using the Firestore emulator and a local or test bucket), `test`, `typecheck`.

### Task 5: Container and local run

**Files:** `server/Dockerfile`, `server/.dockerignore`, `server/README.md`

- [x] Multi-stage image on `node:24-slim`. **The build context is the repository root**, because the server imports `src/io/shareProtocol.ts`. Copy only `server/` and `src/io/shareProtocol.ts`. Run as the non-root `node` user.
- [x] `server/README.md`: what the service does (adapted from `worker/README.md`), how to run it locally with the emulator, and how to try it against `npm run dev` with `VITE_SHARE_SERVICE=http://localhost:8080`, using Cloudflare's Turnstile **test keys** as `worker/README.md` describes.

**Done when:** a link can be made, opened, brought up to date and stopped from the app running locally against the container.

### Task 6: Infrastructure as code and deploy workflow

**Files:** `server/infra/setup.sh` (or Terraform under `server/infra/` if the owner prefers), `.github/workflows/deploy-share.yml`

- [ ] Script the resources (idempotent, commented, no secrets):
  - Bucket `sruja-shares-<project>`: uniform access, public-access prevention, lifecycle rule **delete when `daysSinceCustomTime` > 366** (a day of slack beyond the 365-day expiry the service already enforces).
  - Firestore in Native mode, with a **TTL policy** on `uploadCounts.expireAt`.
  - Service account `sruja-share@…` with `roles/storage.objectAdmin` on **that bucket only**, `roles/datastore.user`, and `roles/secretmanager.secretAccessor` on the Turnstile secret only.
  - Artifact Registry repository for the image.
  - Cloud Run service: unauthenticated access (it's a public API; the app calls it from browsers), `--min-instances=0`, `--max-instances=5` (a cost cap), `--memory=256Mi`, `--concurrency=80`, the secret mounted as `TURNSTILE_SECRET_KEY`, and the other variables set from the script.
- [ ] Deploy workflow: runs on push to `main` when `server/**` or `src/io/shareProtocol.ts` changes. Runs the server tests, builds the image, pushes it, and deploys. Authenticates with `google-github-actions/auth` using Workload Identity Federation. Takes project, region and service names from repository variables.

### Task 7: Check the deployed service

Write a short script, `server/scripts/smoke.ts`, and run it against the deployed address. It should check that:

- [ ] `/healthz` answers, and `/config` gives the Turnstile site key, `maxBytes` and `days`.
- [ ] A PUT from an origin that is not allowed gets 403 `origin`.
- [ ] A PUT without the proof gets 403 `proof`.
- [ ] A body over 512 kB gets 413 `size` and is not read in full.
- [ ] A GET of an unknown id gets 404 `none`.
- [ ] A spoofed `X-Forwarded-For` does not change the rate-limit key. Twenty-one requests with different spoofed values from one machine must still meet 429.
- [ ] The bucket cannot be read without credentials (`curl https://storage.googleapis.com/<bucket>/s/<id>` gives 401 or 403).
- [ ] End to end in a browser: make a link in the app built with the new `VITE_SHARE_SERVICE`, open it in a private window, update it, stop it.

### Task 8: Remove Cloudflare and update the docs

- [x] Delete `worker/` (its code now lives in `server/`).
- [x] Rewrite `docs/sharing-deploy.md` as the GCP checklist, covering the owner-only steps above with exact commands.
- [x] In `docs/decisions.md` under **Sharing**, add a dated entry: moved to GCP on the owner's decision for long-term growth (accounts, team links); the old Cloudflare service was never deployed; the protocol and encryption are unchanged. Update the "R2 needs nothing to run…" reasoning so it no longer reads as the current choice.
- [x] Update `docs/security/share-links.md`: replace the Cloudflare-specific points (`CF-Connecting-IP`, the rate-limit binding, `workers.dev`) with the GCP equivalents and with what Task 7 confirmed.
- [x] Update the sharing row in `docs/build-status.md` and the share-links section in the README.

**Phase 1 done when:** the app's share flow works against Cloud Run in production; every test from the old worker passes in `server/`; Task 7's checks all hold; nothing Cloudflare-specific is left in the repo; and the docs describe what is deployed.

---

## Phase 2: accounts and team links (outline: write the spec first)

Phase 2 changes the product, not just the hosting. **Start by writing `docs/spec/18-accounts-and-team-sharing.md` and getting the owner's approval.** Don't write code until then. The spec must decide:

1. **Sign-in.** Firebase Auth with Google sign-in. The app already does Google OAuth for Drive (`src/io/files/googleAuth.ts`). Decide whether the two share one sign-in or stay separate, and keep "no tokens stored" (`docs/decisions.md`) true, or change that decision on purpose.
2. **Two kinds of link:**
   - **Anyone with the link**: today's encrypted link, unchanged. The server can't read it. Signing in only adds ownership.
   - **Only my team**: the server can read it (no key in the link), and opening it requires signing in as a member of an allowed Google Workspace domain or group. This is the mode that later allows comments (`docs/spec/15-comments.md`), server-side review and search. Say clearly in the UI which mode a link uses.
3. **My links.** Firestore `shares/{id}`: `{ owner uid, mode, title, createdAt, updatedAt, expiresAt }`. Shown on every device once signed in. The browser-held `word` stays for anonymous links; for signed-in owners, ownership checked by Firebase ID token replaces it.
4. **Server checks.** Cloud Run verifies Firebase ID tokens (`firebase-admin`) for owner and team actions. Firestore security rules deny all direct client writes unless the spec deliberately allows them.
5. **Bot check.** Keep Turnstile, or move to Firebase App Check with reCAPTCHA Enterprise. Pick one; don't run both.
6. **Expiry and deletion.** What happens to a signed-in user's links when they delete their account, and whether team links expire.
7. **Privacy wording.** Today the app promises that a diagram is kept in the browser and that the server can't read shared copies. Team mode breaks the second promise for those links, so say so plainly where the link is made.

Then plan Phase 2 as its own document in `docs/superpowers/plans/`, in this format.
