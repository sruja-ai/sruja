# Watching team links (W.1–W.4) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Team links gain versions, publish-with-a-note, structural change summaries, per-person watching with an in-app "updated since you looked" list, and chat-channel notices (Google Chat, Slack, Teams). Email (W.5) is deliberately deferred.

**Architecture:** The server (one Cloud Run service) keeps each publish as a version document under `shares/{id}/versions/{n}`, guarded by `If-Match` against lost updates. Watchers live at `shares/{id}/watchers/{uid}`, chat webhooks at `shares/{id}/hooks/{n}`. The browser computes the change summary at publish from the version it last published, and stores what it saw in browser storage only. Nothing new runs anywhere: same service, same Firestore.

**Tech Stack:** TypeScript, React 19 + zustand (app), vitest (both), Firestore via `@google-cloud/firestore` (server). Node ≥ 24.

**Spec:** [docs/spec/20-watching-team-links.md](../../spec/20-watching-team-links.md) — this plan implements its W.1–W.4 and its pull-request list rows 1–9; rows 10–12 (W.5 email) are out of scope. Decisions this plan makes where the spec left the owner's defaults standing: 20 versions kept; notices go to channels on **every** publish until W.5 introduces the two-button distinction; the watcher `channel` field is omitted until W.5.

## Global Constraints

- Every task: `npm run check` passes from the repo root, and `npm test` + `npm run typecheck` pass from `server/`. Run both before each commit.
- Copy: the app's words follow `docs/spec/20-watching-team-links.md` verbatim where it fixes them (the newer-version bar sentence, the sheet's 90-day wording). House tone: plain, short sentences (see `docs/design-system.md`).
- The note is at most 140 characters (`String(note).slice(0, 140)` server-side, `maxLength={140}` app-side).
- A summary is at most 20 lines shown before "and N more changes"; the stored summary itself is never truncated.
- The latest 20 versions are kept; publishing a 21st deletes the oldest **in the same Firestore transaction**.
- A version expires with its link: each version doc carries `expiresAt` copied from the link at publish time; endpoints refuse everything once the link record is gone or expired (TTL may lag a day; the service checks `expiresAt` itself, as it already does for the link).
- Team auth on every new path is the existing `signInForTeam` + `who.hd === record.teamDomain` + fresh sign-in (≤ 7 days). Owner-only for hooks. Refusals keep the existing status/word pairs: 401 `word`, 403 `team` (wrong domain or personal account), 404 `none` (expired or gone).
- Anonymous links are never watchable: every new route requires a Firebase bearer token and an existing team record; a bare GET of any subpath answers 404 `none` like the main route already does.
- Ids: every test id is 16 chars from `[A-Za-z0-9_-]` (`SHARE_ID`).
- The diagram is never sent to a chat channel; only title, version, who, note, summary and a link.

## Review Focus

The five inputs most likely to bite a person, and the task whose tests pin each:

1. **Two tabs publish at once** — the loser must get `409 version` and a reload offer, never a silent overwrite. (Task 3)
2. **Someone from another Workspace, or with a stale sign-in, on a new path** (`head`, `versions`, `watch`) — refused with the same words as the main route. (Tasks 4, 5)
3. **A teammate who is not the owner touches hooks** — cannot list, add, remove or test, ever. (Task 6)
4. **A webhook on a host outside the allowlist** — refused before any fetch is made, so the service can never be made to call somewhere else. (Task 6)
5. **A block whose id is kept but name changed, and a block merely moved into a group** — the diff says "renamed", and says nothing about the move; a notice must never read "+ X · − X". (Task 7)

---

### Task 1: Version records in the store

**Files:**
- Modify: `server/src/records.ts`
- Modify: `server/src/shareRecords.ts`
- Test: `server/src/shareRecords.test.ts`

**Interfaces:**
- Produces (later server tasks consume):
  - `ShareRecord` gains `version?: number; note?: string; summary?: string; publishedAt?: Date`
  - `export type TeamVersion = { n: number; diagramJson: string; note: string; summary: string; publishedAt: Date; publishedBy: string; expiresAt: Date }`
  - `ShareStore` gains:
    - `versions(id: string): Promise<TeamVersion[]>` — ascending by `n`
    - `appendVersion(id: string, version: TeamVersion, keep: number): Promise<void>` — one transaction: writes `versions/{n}` and deletes docs with `n <= version.n - keep`
    - `deleteTeam(id: string): Promise<void>` — deletes `versions/*`, then the link doc (callers stop using plain `delete` for team links)
  - `ShareDb` type gains `collectionGroup(name)` and `runTransaction(fn)`; doc objects get a `ref`-free shape: transaction ops take the same doc objects `collection().doc()` returns (`tx.set(doc, data)`, `tx.delete(doc)`), and `collectionGroup(...).where(...).get()` returns docs shaped `{ id: string; data(): Record<string, unknown>; ref: { parent: { parent: { id: string } } } }` (needed by Task 5).

- [ ] **Step 1: Write the failing tests** in `shareRecords.test.ts` (the file's fake-db pattern extends: fake `runTransaction` applies `tx.set`/`tx.delete` to its in-memory docs immediately; fake `collectionGroup` scans every collection path ending in the name):
  - `appends a version and lists them oldest first` — `appendVersion(id, { n: 2, ... }, 20)` then `versions(id)` returns `[{ n: 1 }, { n: 2 }]` with all fields kept (`publishedAt` survives as Date).
  - `a version past keep deletes the oldest` — append n = 21 with `keep: 20`; `versions(id)` has exactly 20 docs, `n` 2…21; doc `1` gone.
  - `deleting a team link takes its versions` — two versions then `deleteTeam(id)`; `versions(id)` is `[]` and `get(id)` is `null`.
  - `toData keeps version, note, summary and publishedAt on the link record` — round-trip a record with `version: 7, note, summary, publishedAt` through `put`/`get`.
- [ ] **Step 2: Run** `npm test -- src/shareRecords.test.ts` from `server/` — expect FAIL (methods missing).
- [ ] **Step 3: Implement** the types in `records.ts` and the three store methods in `shareRecords.ts`. Version doc id is `String(n)`. `deleteTeam` loops `versions(id)` deleting each, then the link doc.
- [ ] **Step 4: Run** the file's tests — PASS. **Step 5: Commit** `git commit -m "feat(server): versions subcollection on team links"`

### Task 2: Publishes become versions (putTeam + If-Match + 409)

**Files:**
- Modify: `server/src/service.ts` (`putTeam`, team `GET` branch, `Env`)
- Test: `server/src/service.test.ts` (team `describe` block)

**Interfaces:**
- Consumes: Task 1's `appendVersion`, `versions`, `deleteTeam`.
- Produces:
  - `Env` gains `verifyFirebase` returning `{ uid; hd?; authTime?; signInProvider?; email? }` (email added to the `Who` type; `firebaseSession.verifyFirebase` also returns `decoded.email` — one line there and in `session.ts`'s `SessionDeps.verifyFirebase` type).
  - `Env` gains optional `VERSION_HEADER = 'If-Match'` handling; the const `VERSION_HEADER` is exported from `src/io/shareProtocol.ts` (both sides import it, as they do `EDIT_HEADER`) and added to the service's `HEADERS` CORS list.
  - New refusal word `'version'` returned as `409 { error: 'version' }`.
  - Team `PUT` body gains optional `note`, `summary`; team `GET` reply gains `version`, `publishedAt`, `note`, `summary`.

- [ ] **Step 1: Write the failing tests** (reuse the team block's `as()`/`teamPut` helpers; team puts now may pass `If-Match` in headers):
  - `the first make is version 1 and keeps a version document` — put `{ title, diagram, note: '', summary: '' }`; reply has `version: 1`; store has `versions/{id}` doc `1` with `diagramJson`, `publishedAt`, `publishedBy` (the email), `expiresAt` equal to the link's.
  - `a publish bumps the version and keeps the note` — create, then put again with `note: 'Payments now writes to the outbox'` and `If-Match: '1'`; reply `version: 2`; link record has `note`, `summary`, `publishedAt`; two version docs exist.
  - `a publish with a stale If-Match is refused with 409 version` — create, then put with `If-Match: '1'` again (the version is already 2); expect `409` and `{ error: 'version' }`; `versions(id)` still lists 2 docs and the link record still has the version-2 diagram.
  - `a publish with no If-Match on an existing link is refused` — same refusal (the browser always says what it last saw).
  - `stopping a team link takes its versions` — create twice, `DELETE`; `versions(id)` empty.
  - `a team get answers version, publishedAt and the note beside the diagram` — create with a note; `GET` reply `toMatchObject({ version: 1, note })`.
- [ ] **Step 2: Run** `npx vitest run src/service.test.ts` from `server/` — FAIL.
- [ ] **Step 3: Implement** in `putTeam`: read `If-Match`; when `existing` is a team record, require `If-Match === String(existing.version ?? 1)` else `reply(409, …, { error: 'version' })`. On success compute `const version = (existing?.version ?? 0) + 1`, put the record with `version`, `note`, `summary` (both `slice(0, 140)` and `slice(0, 2000)` respectively — a summary is at most 20 lines of at most ~100 chars), `publishedAt: new Date(made)`, then `appendVersion(name, { n: version, diagramJson, note, summary, publishedAt, publishedBy: who.email ?? '', expiresAt }, 20)`. The team `GET` branch adds the four fields to the reply. Replace `env.RECORDS.delete(name)` in the team DELETE branch with `deleteTeam`.
- [ ] **Step 4: Run** the file — PASS. **Step 5: Commit** `feat(server): publishes are versions, guarded by If-Match`

### Task 3: Head and version routes

**Files:**
- Modify: `server/src/service.ts` (routing + three branches)
- Test: `server/src/service.test.ts`

**Interfaces:**
- Produces:
  - Routing: `const route = /^\/s\/([^/]+)(\/(head|versions|watch|hooks)|\/versions\/(\d+))?$/` replaces the old single-name match; `name = route[1]`, `sub = route[3]`, `old = route[4] ? Number(route[4]) : null`. `SHARE_ID` still gates `name`. All existing branches unchanged; `GET /s/{id}/head`, `GET /s/{id}/versions`, `GET /s/{id}/versions/{n}` new.
  - Replies: head `{ version, publishedAt, note }`; versions `{ versions: [{ n, publishedAt, publishedBy, note, summary }] }` (never a diagram body); one version `{ diagram, note, publishedAt, publishedBy, summary }` with `version: n`.

- [ ] **Step 1: Write the failing tests**:
  - `head answers the small answer to the maker's Workspace` — create with note; `GET /s/{id}/head` with same-domain token → `200 { version: 1, publishedAt, note }` and the body has no `diagram` key.
  - `head is refused to another Workspace, a personal account, and a stale sign-in` — `403 { error: 'team' }`, `403 { error: 'team' }`, `401 { error: 'word' }` respectively (reuse the existing open-test's three `as()` overloads).
  - `a bare get of head without a token says none` — `404 { error: 'none' }` (it must not reveal the link exists).
  - `versions lists every version without a diagram body` — create twice; `GET /s/{id}/versions` → `{ versions: [{ n: 1 }, { n: 2 }] }`, `JSON.stringify(body)` does not contain `"diagram"`.
  - `one version answers its diagram` — `GET /s/{id}/versions/1` → `200 { diagram, version: 1 }`; `/versions/3` → `404 { error: 'none' }`; `/versions/0` → `404 { error: 'none' }`.
  - `every new path refuses an expired link` — create, force `expiresAt` into the past in the store, `GET head`/`versions` → `404 { error: 'none' }`.
- [ ] **Step 2: Run** — FAIL. **Step 3: Implement** the three branches after the existing team GET branch, each: expired → `404 none`; `signInForTeam`; `who.hd !== record.teamDomain` → `403 team`; then read from `env.RECORDS`.
- [ ] **Step 4: Run** whole `service.test.ts` — PASS. **Step 5: Commit** `feat(server): head and version routes`

### Task 4: Watchers

**Files:**
- Modify: `server/src/records.ts`, `server/src/shareRecords.ts`, `server/src/service.ts`, `server/src/main.ts`
- Test: `server/src/shareRecords.test.ts`, `server/src/service.test.ts`

**Interfaces:**
- Consumes: Tasks 1–3.
- Produces:
  - `export type Watcher = { uid: string; email: string; since: Date; lastSeenVersion: number }`
  - `ShareStore` gains: `watchers(id): Promise<Watcher[]>`; `watch(id, watcher: Watcher): Promise<void>` (upsert, keeps an existing `since`); `unwatch(id, uid): Promise<void>`; `setLastSeen(id, uid, version: number): Promise<void>` (no-op when no watcher doc); `watchingFor(uid): Promise<{ id: string; watcher: Watcher }[]>` (collection-group query on `watchers` where `uid`).
  - Routes: `PUT /s/{id}/watch` → `200 { watching: true }`; `DELETE /s/{id}/watch` → `204`. Both need team auth (fresh sign-in, `hd === teamDomain`), not ownership.
  - `GET /s/{id}` (team) sets the caller's `lastSeenVersion` to the link's version when they watch it.
  - `putTeam` on **create** (version 1) auto-watches the owner (`email: who.email ?? ''`) and sets their `lastSeenVersion` on every publish.
  - `GET /me/watching` in `main.ts` (same shape as `/me/shares`: OPTIONS + GET + bearer) → `{ watching: [{ id, title, latestVersion, lastSeenVersion, note, publishedAt }] }`, expired links left out, sorted by `publishedAt` newest first.

- [ ] **Step 1: Failing store tests** in `shareRecords.test.ts`: upsert keeps `since`; `unwatch` removes; `setLastSeen` no-op for a stranger; `watchingFor` finds by uid with the share id.
- [ ] **Step 2: Failing service tests** in `service.test.ts`:
  - `a teammate may watch and stop` — create; `PUT /s/{id}/watch` with another same-domain uid → `200`; store has the watcher with `lastSeenVersion: 1`; `DELETE` → `204`; watchers empty.
  - `another Workspace cannot watch` — `403 { error: 'team' }`; personal account → `403 { error: 'team' }`; stale sign-in → `401`.
  - `the owner watches from the start and may stop` — after create, `watchers(id)` contains the owner uid; owner `DELETE /s/{id}/watch` → `204`.
  - `opening the link sets lastSeenVersion` — teammate watches (lastSeen 1); owner publishes version 2; teammate `GET /s/{id}`; `watchers(id)` shows `lastSeenVersion: 2`.
  - `me/watching lists watched links with the unseen parts` — teammate watches; owner publishes 2 with note; teammate `GET /me/watching` → one row `{ latestVersion: 2, lastSeenVersion: 1, note }`; after opening, `lastSeenVersion: 2`.
- [ ] **Step 3: Run** both test files — FAIL, then implement, then PASS (`npx vitest run src/service.test.ts src/shareRecords.test.ts`).
- [ ] **Step 4: Commit** `feat(server): watchers, last seen, and /me/watching`

### Task 5: Change summaries computed at publish (app side of W.2's flow)

**Files:**
- Modify: `src/io/share.ts`, `src/io/shareProtocol.ts`
- Test: `src/io/share.test.ts`

**Interfaces:**
- Consumes: server Tasks 2–4.
- Produces (the app's whole client surface for W.1–W.4; later app tasks call these):
  - `Refusal` gains `'version' | 'hook' | 'hooks'`; `REFUSALS` list too.
  - `whyNot` gains, for `about: 'publish'`: `'version'` → `'Someone published a newer version just now. Reload the latest, then publish again.'`; `'hook'` → `'The channel did not take the message. Check the webhook URL, or make a new one.'`; `'hooks'` → `'A link can have at most three channels.'`
  - `sendTeamShare(id, share: TeamShare & { note: string; summary: string; lastSeen: number | null }, idToken)` — sends `If-Match: String(lastSeen)` only when `lastSeen !== null`; reply type becomes `TeamLink & { version?: number; publishedAt?: string }`.
  - `fetchTeamShare`'s reply gains `version?: number` (the team `GET` reply now carries it).
  - `export type TeamHead = { version: number; publishedAt: string; note: string }`; `fetchTeamHead(id, idToken): Promise<Reply<TeamHead>>`
  - `export type TeamVersionInfo = { n: number; publishedAt: string; publishedBy: string; note: string; summary: string }`; `fetchTeamVersions(id, idToken): Promise<Reply<TeamVersionInfo[]>>`
  - `fetchTeamVersion(id, n, idToken): Promise<Reply<{ diagram: unknown; note: string; publishedAt: string; publishedBy: string; summary: string }>>`
  - `watchTeam(id, idToken)`, `unwatchTeam(id, idToken)`: `Promise<Reply<undefined>>`
  - `export type Watching = { id: string; title: string; latestVersion: number; lastSeenVersion: number; note: string; publishedAt: string }`; `listWatching(idToken): Promise<Reply<Watching[]>>` (`GET /me/watching`)
  - `export type TeamHook = { n: number; host: string; last4: string; failures: number; disabled: boolean }`; `addTeamHook(id, url, idToken): Promise<Reply<TeamHook>>`; `listTeamHooks(id, idToken): Promise<Reply<TeamHook[]>>`; `removeTeamHook(id, n, idToken)`, `testTeamHook(id, n, idToken)`: `Promise<Reply<undefined>>`

- [ ] **Step 1: Failing tests** in `share.test.ts` following its `shareFetchIs` stand-in pattern: each function asks the right method/path/headers — `sendTeamShare` sends `If-Match` when `lastSeen` is set and not when null; `fetchTeamHead` GETs `/s/{id}/head` with the bearer; `addTeamHook` PUTs JSON `{ url }` to `/s/{id}/hooks`; `testTeamHook` POSTs `/s/{id}/hooks/{n}`; `removeTeamHook` DELETEs; `watchTeam` PUTs `/s/{id}/watch`; `listWatching` GETs `/me/watching`; a `409 { error: 'version' }` reply comes back as `{ ok: false, reason: 'version' }`; `whyNot('version', 'publish')` says the reload sentence.
- [ ] **Step 2: Run** `npx vitest run src/io/share.test.ts` from the repo root — FAIL.
- [ ] **Step 3: Implement.** Step 4: PASS. Step 5: Commit `feat(app): the app speaks versions, watching and hooks`

### Task 6: Hooks on the server

**Files:**
- Modify: `server/src/records.ts`, `server/src/shareRecords.ts`, `server/src/service.ts`, `server/src/main.ts`
- Test: `server/src/shareRecords.test.ts`, `server/src/service.test.ts`

**Interfaces:**
- Produces:
  - `export type Hook = { n: number; url: string; failures: number; disabled: boolean; createdAt: Date }`
  - `ShareStore` gains `hooks(id): Promise<Hook[]>` (ascending `n`), `putHook(id, hook: Hook): Promise<void>`, `deleteHook(id, n): Promise<void>`.
  - `Env` gains `NOTIFY?: { post(url: string, text: string): Promise<boolean> }` and `APP_ORIGIN?: string` (the real one wired in `main.ts` with `fetch` and a 5-second `AbortSignal.timeout`; `APP_ORIGIN` from `process.env.APP_ORIGIN ?? 'https://sruja.ai'`).
  - `export const HOOK_HOSTS = ['chat.googleapis.com', 'hooks.slack.com']` and `HOOK_SUFFIXES = ['.webhook.office.com', '.logic.azure.com']`; `export function hookHostOk(url: string): boolean` — `URL`-parse, `hostname ===` a host or `endsWith` a suffix; anything unparseable is false.
  - `export function hookMessage(input: { title: string; version: number; by: string; note: string; summary: string; link: string }): string` — lines: `` `${title} — version ${n} by ${by}` ``; the note (when not empty); the summary's first 20 lines then `and ${k} more changes`; the link last.
  - Routes (all owner-only after team auth, JSON in/out): `PUT /s/{id}/hooks` body `{ url }` → `201 { n, host, last4 }`, `400 { error: 'hooks' }` at three, `400 { error: 'word' }` for a bad URL or a host outside the allowlist; `GET /s/{id}/hooks` → `{ hooks: [{ n, host, last4, failures, disabled }] }` — **never `url`**; `DELETE /s/{id}/hooks/{n}` → `204`; `POST /s/{id}/hooks/{n}` → `200 { sent: true }` or `502 { error: 'hook' }`. `host` = the URL's hostname; `last4` = the URL's last four characters.
  - Notify on publish: after `putTeam` builds its reply (and only when `existing` was a team record, i.e. a real update), `void notifyHooks(env, name, { title, version, by, note, summary })` reads `hooks(id)`, skips `disabled`, posts `hookMessage({ ..., link: `${env.APP_ORIGIN ?? 'https://sruja.ai'}/#s=${name}` })`; a failure bumps `failures`, a success resets it to 0, and `failures >= 3` sets `disabled: true`. The reply is never slowed: the posts happen after the Response is returned.

- [ ] **Step 1: Failing store tests**: `putHook` round-trip; `deleteHook` removes; `hooks` orders by `n`.
- [ ] **Step 2: Failing service tests** (`as()` gains a `NOTIFY` recorder the team block can inject):
  - `the owner adds a hook and sees only its host and last four` — `PUT hooks` with `https://hooks.slack.com/services/ABCD/wxyz` → `201 { n: 1, host: 'hooks.slack.com', last4: 'wxyz' }`; `GET hooks` shows one row without `url`.
  - `a url on another host is refused before anything is fetched` — `https://evil.example/x` → `400 { error: 'word' }` and the `NOTIFY` stand-in never called.
  - `a teammate who is not the owner cannot read, add, remove or test a hook` — all four with a same-domain stranger's token → `403 { error: 'word' }`.
  - `a fourth hook is refused` — three added, fourth → `400 { error: 'hooks' }`.
  - `a test message is posted, and a failed one says hook` — `NOTIFY.post` returning true → `200 { sent: true }` and the recorded text contains the title; returning false → `502 { error: 'hook' }`.
  - `a hook that fails three times in a row is switched off` — three publishes with `post` false → hook `disabled: true`; a fourth publish posts nothing.
  - `a publish tells the channels after the reply is built` — one publish with one hook: the reply resolves first (assert reply `version`), then the recorded post contains `` `— version 2 by ` ``, the note, and `/#s=${id}`.
- [ ] **Step 3: Implement.** Step 4: both files PASS. Step 5: Commit `feat(server): chat hooks with an allowlist and a failure cutoff`

### Task 7: diffDesigns and the summary (W.2 core)

**Files:**
- Modify: `src/io/compare.ts`
- Test: `src/io/compare.test.ts`

**Interfaces:**
- Produces (consumed by Task 9's publish flow):
  ```ts
  export type DesignDiff = {
    blocksAdded: ModelNode[]
    blocksRemoved: ModelNode[]
    blocksRenamed: { before: ModelNode; after: ModelNode }[]
    connectionsAdded: ModelEdge[]
    connectionsRemoved: ModelEdge[]
    connectionsChanged: { before: ModelEdge; after: ModelEdge }[]
    diagramsBeneathAdded: ModelNode[] // nodes whose `opens` id exists only in `after`
  }
  export function diffDesigns(before: Model, after: Model): DesignDiff   // pure, synchronous, matched by id
  export function summarizeChanges(diff: DesignDiff, questions: DesignComparison, names: (id: string) => string): string[]
  ```
  Line formats (exact, joined one change per line, in this order):
  - block added `` `+ ${name} (${type})` ``, removed `` `− ${name}` ``, renamed `` `${before.name} → ${after.name}` ``
  - connection added `` `+ ${fromName} → ${toName}${label ? ` (${label})` : ''}` ``; removed `` `− ${fromName} → ${toName}` ``; changed `` `${fromName} → ${toName}: ${changedKeys.join(', ')}` `` (`label` counts as a changed key; `line` style does not)
  - questions: `` `${settled.length} settled · ${added.length} new${added[0] ? `: "${added[0].words}"` : ''}` `` — a question's words are its `words` property (`Asked` spreads `Omit<Finding, 'targetId'>`); when both counts are 0, no line
  - diagrams beneath: `` `+ "${node.name} inside"` ``
  `names` resolves ids to block names for connection ends (falls back to the raw id, as `aboutOf` does).

- [ ] **Step 1: Failing tests** — the spec's done-when list, each as its own test with a two-node base model:
  `a block added is said`, `a block removed is said`, `a kept id with a new name is a rename, not a remove and an add` (asserts `blocksRemoved` empty, one rename), `a connection's kind or timeout change is said` (a `props` change with key `timeout` yields `Payments → Stripe: timeout`), `a block moved into a group is said as nothing` (same ids, `parent` changed — every array empty), `a diagram beneath added is said` (`opens: 'd2'` in after), `the summary is at most twenty lines and the rest is counted` (26 changes → `summarizeChanges` returns 20 lines and the caller renders `and 6 more changes`; the function itself returns all lines — truncation is display-only, so this test asserts `lines.length === 26` plus a `twentyLineNotice` helper? — no: `summarizeChanges` returns all lines and the notice is computed where shown; the test asserts the order: blocks, connections, questions, diagrams beneath).
- [ ] **Step 2: Run** `npx vitest run src/io/compare.test.ts` — FAIL. Step 3: Implement. Step 4: PASS. Step 5: Commit `feat(app): diffDesigns says what changed between versions`

### Task 8: The publish flow in the Share sheet (W.1 + W.2 shown)

**Files:**
- Create: `src/state/teamLinks.ts`
- Modify: `src/panels/share.ts`, `src/panels/ShareDialog.tsx`
- Test: `src/state/teamLinks.test.ts`, `src/panels/share.test.tsx`

**Interfaces:**
- Consumes: Tasks 5, 7 (`diffDesigns`, `compareDesigns`, `otherPacksOf`).
- Produces:
  ```ts
  // src/state/teamLinks.ts — browser-side memory of team links (never in a downloaded file).
  export type Origin = { share: string; version: number }
  export type TeamLinkRecord = { version: number; note: string; summary: string; diagramJson: string; publishedAt: string }
  export function originOf(diagramId: string, storage: Storage): Origin | null
  export function setOrigin(diagramId: string, origin: Origin, storage: Storage): void
  export function forgetOrigin(diagramId: string, storage: Storage): void
  export function teamLinkRecordOf(shareId: string, storage: Storage): TeamLinkRecord | null
  export function setTeamLinkRecord(shareId: string, record: TeamLinkRecord, storage: Storage): void
  ```
  Storage keys: `sruja:origins` (a map of diagram id → origin), `sruja:teamLinks` (a map of share id → record). Follow the storage-access pattern of `src/state/prefs.ts` (guarded get/set, JSON parse that tolerates junk).
  - `ShareSheet` gains: `team?: { url: string; until: string; version: number | null; publishing: boolean; conflict: boolean; note: string; summary: string | null }` and `ShareActions` gains `setTeamNote(note: string)`, `publishTeam(note: string)`, `reloadLatest()`. The button reads **Publish update** when the sheet's team link exists; the note field sits under it with `placeholder="What changed, in a line"`; below, the sheet repeats `Team links last 90 days by default. Publishing restarts that.` and shows the summary the watchers will be told before the send (`summary` lines rendered as a list).

- [ ] **Step 1: Failing tests** in `teamLinks.test.ts`: set/roundtrip/forget an origin and a record; junk in storage reads as null.
- [ ] **Step 2: Failing component tests** in `share.test.tsx` (team mode with an existing link): the button reads `Publish update`; typing a note over 140 characters is capped by `maxLength`; pressing publish shows the computed summary before sending; after a `409 version` refusal the sheet shows `Someone published a newer version just now.` with a **Reload the latest** button that re-fetches and clears `conflict`; after success the record in storage has the new version and note.
- [ ] **Step 3: Implement.** `publishTeam` flow: token from `firebaseAuth().idToken()`; `record = teamLinkRecordOf(id)` — when `null` (or the sheet's version is past the record's), `fetchTeamVersion(id, headVersion)` fills it; `base = JSON.parse(record.diagramJson)`, `after = JSON.parse(toTeamJson())`; `summary = summarizeChanges(diffDesigns(base, after), compareDesigns(base, after, packs, packs), names).join('\n')` with both pack lists from `await otherPacksOf(...)`; `sendTeamShare(id, { title, days, diagram, note, summary, lastSeen: record?.version ?? null }, token)`; on ok store the record with the replied version and publishedAt; on `'version'` set `conflict: true`.
- [ ] **Step 4: Run** both files, then `npm run check` — PASS. Step 5: Commit `feat(app): Publish update with a note and a summary`

### Task 9: Origin, the newer-version bar, and version history

**Files:**
- Modify: `src/state/diagrams.ts` (`openShared` team branch)
- Create: `src/panels/VersionBar.tsx`
- Modify: `src/App.tsx` (render the bar above the status bar)
- Test: `src/panels/VersionBar.test.tsx`

**Interfaces:**
- Consumes: Task 8's `originOf`/`setOrigin`, Task 5's `fetchTeamHead`/`fetchTeamVersion`/`fetchTeamVersions`.
- Produces: on opening a team link, the new diagram records `setOrigin(diagramId, { share: link.id, version: fetched.value.version ?? 1 })` (the team `GET` reply's `version`, added to `fetchTeamShare`'s reply type in Task 5). A copy's own publish (Task 7) updates the origin to the new version. Version history: a dialog listing `n`, date, who, note, and the summary's lines in full; a row click opens that version as a new diagram titled `${title} (version ${n})`.

- [ ] **Step 1: Failing tests** for `VersionBar` (renders from props: `head: TeamHead | null`, `origin: Origin | null`, `watching: boolean`, callbacks `openLatest`, `showHistory`, `toggleWatch`):
  - `the bar says a newer version with the note` — head version 9, origin 7 → text matches `A newer version, 9, was published` and contains the note; the button reads `Open it beside this one`.
  - `no bar when the copy is the latest` — head 7, origin 7 → renders nothing.
  - `the bar offers Watch, which reads Watching once pressed` — the button's label follows the `watching` prop via the `toggleWatch` callback (the real `watchTeam` call is wired in Task 10).
  - `the bar opens the version history` — callback fires.
- [ ] **Step 2: Failing tests** for history rows (inside the same file or `VersionBar.test.tsx`): a list of `TeamVersionInfo` renders `n`, date, who, note, summary lines; clicking a row calls `openVersion(n)`.
- [ ] **Step 3: Implement** the components; wire `App.tsx`; wire `openShared`'s team branch to set the origin, and a `visibilitychange`/focus listener (in `VersionBar`'s parent, at most once a minute) that asks `fetchTeamHead` for copies with an origin behind. Opening the latest calls `fetchTeamVersion(share, head.version)` and opens it through the same import path as `openShared`, origin set to the latest.
- [ ] **Step 4: Run** the file and `npm run check` — PASS. Step 5: Commit `feat(app): a copy remembers its link, and a bar says when it is behind`

### Task 10: Watch buttons and the Watching list (W.3)

**Files:**
- Modify: `src/panels/VersionBar.tsx` (the bar's and the history's watch buttons call `watchTeam`/`unwatchTeam`), `src/panels/ShareDialog.tsx` (a Watch row under an origin link), `src/panels/MyLinks.tsx`, `src/panels/MoreMenu.tsx` (the count), `src/panels/more.ts` (pure count helper)
- Test: `src/panels/MyLinks.test.tsx`, `src/panels/more.test.ts`, `src/panels/VersionBar.test.tsx`

**Interfaces:**
- Consumes: Task 5's `watchTeam`, `unwatchTeam`, `listWatching`; Task 7's origins.
- Produces: `more.ts` gains `export function unseenCount(watching: Watching[]): number` (`latestVersion > lastSeenVersion`). MyLinks renders a second list, **Watching**, each row: title, latest version, a dot and the note when unseen; a row click opens the team link through `openShared` (which sets `lastSeenVersion` server-side). MoreMenu's My links button shows the count when > 0.

- [ ] **Step 1: Failing tests**: `unseenCount` counts only links with something unseen (0, mixed, all-seen cases). MyLinks with a `listWatching` stand-in: two watched links, one behind → one dot and that link's note shown; the signed-out state is unchanged. MoreMenu shows `3` on the button with three unseen, nothing with zero.
- [ ] **Step 2: Run** the three test files — FAIL. Step 3: Implement. Step 4: `npm run check` — PASS. Step 5: Commit `feat(app): Watch, the Watching list, and the unseen count`

### Task 11: Tell a channel (W.4 app side)

**Files:**
- Modify: `src/panels/share.ts`, `src/panels/ShareDialog.tsx`
- Test: `src/panels/share.test.tsx`

**Interfaces:**
- Consumes: Task 5's hook functions; Task 6's server. `ShareSheet` gains `hooks?: { list: TeamHook[]; adding: boolean; url: string; trouble: string | null }`; `ShareActions` gains `setHookUrl(url)`, `addHook()`, `removeHook(n)`, `testHook(n)`. The sheet section, under **Tell a channel**: an URL field, **Add**, each saved hook as `host ····last4` with **Send a test** and **Remove**, a disabled hook shown with the reason `A hook that fails three times in a row is switched off`.

- [ ] **Step 1: Failing tests**: adding a hook calls `addTeamHook` with the field's value and clears the field; the list renders `hooks.slack.com ····wxyz`; a hook on a refused host shows `whyNot('word')`'s trouble; **Send a test** calls `testTeamHook`; remove calls `removeTeamHook`.
- [ ] **Step 2: Run** — FAIL. Step 3: Implement. Step 4: `npm run check` — PASS. Step 5: Commit `feat(app): Tell a channel, with a test message`

### Task 12: Smoke script and TTL setup

**Files:**
- Modify: `server/scripts/smoke.ts`, `server/infra/setup.sh`
- Modify: `server/README.md` (a paragraph on the new paths and the TTL)

**Interfaces:**
- Consumes: everything server-side.

- [ ] **Step 1: Extend `smoke.ts`** following its `holds(...)` pattern, in the team section (which needs the same manual sign-in the script already asks for):
  - bare `GET /s/{id}/head` and `/s/{id}/versions` without a token → `404 none`
  - a publish with a stale `If-Match` → `409 version`
  - `head`/`versions`/`watch` from another Workspace's token → `403 team` (the script's manual checklist gains the same step for the watch route that it already has for open)
  - a teammate (non-owner) token adding a hook → `403`
  - a hook on `https://evil.example/x` → `400`
- [ ] **Step 2: `setup.sh`**: in the Firestore TTL step, add `gcloud firestore fields ttls update expiresAt --collection-group=versions --enable-ttl …` (same skip-if-set pattern as the existing two fields).
- [ ] **Step 3: Run** `npm run typecheck` from `server/` — PASS. (The smoke script runs against a deployed service; it is type-checked, not executed, here.) **Step 4: Commit** `feat(server): smoke covers versions and hooks; TTL on versions`

### Task 13: Docs

**Files:**
- Modify: `README.md` ("Share links" section), `docs/build-status.md` (one dated row), `docs/decisions.md` (under `### Sharing`), `docs/sharing-deploy.md` (the owner checklist gains nothing for W.4 beyond what exists — hooks need no setup; note that there)

- [ ] **Step 1: Write** the four updates. build-status row (dated 15 December): team links gain versions, publish-with-a-note, watching with an in-app unseen list, and chat hooks (Chat, Slack, Teams), email deferred; smoke covers the new paths. decisions entries, one short paragraph each: (a) versions kept at 20, `If-Match` chosen over timestamps because the browser already knows the number; (b) summaries computed in the browser at publish, the server stores them as sent — the server stays free of the rule engine; (c) version docs expire at the expiry their publish set, and endpoints refuse on the link's own expiry — TTL need not be exact; (d) channels are told on every publish until email (W.5) brings the two-button distinction; (e) the watcher `channel` field waits for W.5; (f) an opened version is a fresh copy in the teammate's browser, editable from the start — the app has no read-only mode, and the spec's "read only until it is changed" is met by nothing ever being written over; the bar shows the note only, because `head` stays small, and the summary is one click away in the version list.
- [ ] **Step 2: Run** `npm run check` and `cd server && npm test` — PASS. **Step 3: Commit** `docs: watching team links`

## How we know it works (from the spec, minus email)

When all tasks are done, against a deployed service: the owner publishes three times; a teammate who opened version 1 sees the bar for version 3 on returning and opens it beside their copy; a 21st publish leaves exactly 20 versions; two tabs publishing at once gives one `409`; someone from another domain is refused at every new path; a teammate's Watching list shows a dot and the summary, and loses the dot when they open the link; a test message reaches a real chat channel; a hook URL on another host is refused; the smoke script passes.
