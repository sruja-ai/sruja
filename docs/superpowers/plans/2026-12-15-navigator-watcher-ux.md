# Navigator and watcher UX Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Get the navigator ready for its first outside test on the Samvit platform, make watcher notices open at the changed block, and put the built watcher's words in front of the owner for sign-off.

**Architecture:** Three independent strands. (A) Test readiness: owner filter chips on the map, a private Samvit map, Samvit questions and watcher measures on the outside-testing page. (B) Deep links: at publish the app picks a *landing* (diagram id + block id) from the existing `diffDesigns` result; the server keeps it beside the summary on the link and the version; the chat post, the Watching row, the newer-version bar and History open there through one `landAt` function extracted from the existing `&d=&b=` handling. (C) A review page of the watcher's three moments for the owner's sign-off.

**Tech Stack:** TypeScript, React, Zustand, Vitest (`react-dom/server` rendering in tests), the share service in `server/` on Cloud Run with Firestore.

**Spec:** `docs/superpowers/specs/2026-12-15-navigator-watcher-ux-design.md` (read it with `docs/spec/19-navigate-the-whole-system.md` and `docs/spec/20-watching-team-links.md`).

**Not in this plan:** the fixes the first test round finds (planned from what testers trip on, ⌘K first), and the word changes from the review page (planned after the owner signs off). Both get their own plans.

## Global Constraints

- Every code task ends with `npm run check` passing at the root; tasks touching `server/` also pass `cd server && npm test && npm run typecheck`.
- Each pull request adds a dated row to `docs/build-status.md` and says why in `docs/decisions.md` (spec 20, "Pull requests").
- The Samvit map is never committed to this repo, in any form, including fixtures, screenshots or test data. It lives as a private team link.
- Testers come from inside Tanuh, outside the Samvit team.
- A notice never carries the diagram itself: title, version, who, note, summary, link.
- The owner signs off on the watcher's words before any change to them is made. Task 6 changes no words.
- Copy follows the app's existing voice: plain sentences, no exclamation marks, sentence case.

## Review Focus

1. **A publish where nothing structural changed** (only a note, or only positions moved): no landing is sent, and every link opens at the top as today. Pinned in Task 2 and Task 3.
2. **A landing whose block was removed by a later version:** opening the latest lands on the diagram with no block selected, with the existing toast, never an error. Pinned in Task 5.
3. **A link published before landings existed** (old versions, old Watching rows): no landing, opens at the top, nothing breaks. Pinned in Task 3.
4. **A hostile or oversized landing in the PUT body:** the server keeps only ids that match the link's id rules and length, and drops anything else instead of refusing the publish. Pinned in Task 3.
5. **Owner chips with many owners or long names:** the chip row wraps, never scrolls sideways, and "All" stays first. Pinned in Task 1 (wrapping is checked in the browser step).

---

### Task 1: Owner filter as chips on the map

The design's decision 4: the owner filter is a row of chips, never a form. Today it is a `<select>` (`src/panels/MapPanel.tsx:132-144`).

**Files:**
- Modify: `src/panels/MapPanel.tsx`
- Modify: `src/panels/panels.css` (only if `.chips` / `.chip` from `panels.css:380-410` need a map variant)
- Test: `src/panels/MapPanel.test.tsx`

**Interfaces:**
- Consumes: the existing `owners`, `activeOwner`, `setOwnerFilter` in `MapPanel`; the existing `.chips` / `.chip` / `.chip.is-on` classes.
- Produces: nothing other tasks use.

- [ ] **Step 1: Replace the test `offers an owner filter when blocks carry About owner metadata` with a chips test**

```tsx
it('offers owner filter chips when blocks carry About owner metadata', () => {
  // two diagrams, owners 'Checkout team' and 'Payments team', built as in the existing test
  const html = renderToStaticMarkup(<MapPanel diagrams={diagrams} focus="top" />)
  expect(html).toMatch(/role="group"[^>]*aria-label="Filter map by owner"/)
  expect(html).not.toContain('<select')
  // All first, pressed by default; then one chip per owner, sorted
  expect(html).toMatch(/aria-pressed="true"[^>]*>All</)
  expect(html.indexOf('>All<')).toBeLessThan(html.indexOf('>Checkout team<'))
  expect(html.indexOf('>Checkout team<')).toBeLessThan(html.indexOf('>Payments team<'))
  expect(html.match(/aria-pressed="false"/g)).toHaveLength(2)
})

it('shows no owner chips when no block has an owner', () => {
  // one diagram, no about.owner
  expect(renderToStaticMarkup(<MapPanel diagrams={diagrams} focus="top" />)).not.toContain('Filter map by owner')
})
```

- [ ] **Step 2: Run them and see the first fail**

Run: `npx vitest run src/panels/MapPanel.test.tsx`
Expected: the chips test FAILS (the markup still has `<select`); the second passes.

- [ ] **Step 3: Render the chips in `MapPanel`**

A `<div className="chips map-panel__filter" role="group" aria-label="Filter map by owner">` with one `<button type="button" className="chip" aria-pressed>` for **All** (pressed when `activeOwner === ''`, sets `''`) and one per owner showing the owner's name alone (no "Owner:" prefix), pressed when it is `activeOwner`. Pressing the pressed owner chip again goes back to All. Use `aria-pressed` (a single choice), not the `role="checkbox"` that `Chips` in `fields.tsx` uses for a multi-choice list.

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/panels/MapPanel.test.tsx`
Expected: PASS.

- [ ] **Step 5: Look at it in the browser**

Run `npm run dev`. Open a system whose blocks have six or more owners, some with long names, in the left panel at its narrowest width. Expected: chips wrap onto more lines, nothing scrolls sideways, All comes first, the canvas stays visible, and all three themes show a readable pressed state.

- [ ] **Step 6: Full check, record and commit**

Run: `npm run check` → passes. Add the build-status row and the decisions entry ("the owner filter is chips: one choice at a glance, never a form, per the navigator UX design").

```bash
git add src/panels/MapPanel.tsx src/panels/MapPanel.test.tsx src/panels/panels.css docs/build-status.md docs/decisions.md
git commit -m "feat(map): the owner filter is a row of chips"
```

---

### Task 2: Pick the landing from a diff

**Files:**
- Modify: `src/io/compare.ts`
- Test: `src/io/compare.test.ts`

**Interfaces:**
- Consumes: `DesignDiff` (`src/io/compare.ts:75`).
- Produces:
  - `export type Landing = { diagram: string; block?: string }`, in `src/io/compare.ts`; the same shape `hereIn` returns in `src/io/share.ts`.
  - `export function landingBlockOf(diff: DesignDiff): string | null`: the id of the block a notice should open at, or null when the diagram itself is the landing.

- [ ] **Step 1: Write the failing tests**

```ts
describe('landingBlockOf', () => {
  it('opens at the first added block', () => {
    expect(landingBlockOf({ ...noChange, blocksAdded: [node('q', 'queue'), node('r', 'store')] })).toBe('q')
  })
  it('opens at the first renamed block when none was added', () => {
    expect(landingBlockOf({ ...noChange, blocksRenamed: [{ before: node('a', 'service'), after: { ...node('a', 'service'), name: 'Orders' } }] })).toBe('a')
  })
  it('opens at the far end of the first added connection when no block was added or renamed', () => {
    expect(landingBlockOf({ ...noChange, connectionsAdded: [edge('api', 'db')] })).toBe('db')
  })
  it('opens at the far end of the first changed connection after that', () => {
    expect(landingBlockOf({ ...noChange, connectionsChanged: [{ before: edge('api', 'db'), after: { ...edge('api', 'db'), label: 'reads' } }] })).toBe('db')
  })
  it('opens at the diagram when only blocks went away', () => {
    expect(landingBlockOf({ ...noChange, blocksRemoved: [node('old', 'service')] })).toBeNull()
  })
  it('opens at the diagram when nothing structural changed', () => {
    expect(landingBlockOf(noChange)).toBeNull()
  })
})
```

`noChange` is a `DesignDiff` with every list empty; `node` and `edge(from, to)` come from `src/testing/fixtures.ts`.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/io/compare.test.ts -t landingBlockOf`
Expected: FAIL, `landingBlockOf` is not exported.

- [ ] **Step 3: Implement `landingBlockOf` and `Landing`**

Order: `blocksAdded[0]`, `blocksRenamed[0].after`, `connectionsAdded[0].to`, `connectionsChanged[0].after.to`, `diagramsBeneathAdded[0]`, else null. ("Either end" in the design becomes "the far end": the end the connection points at.)

- [ ] **Step 4: Run the tests**

Run: `npx vitest run src/io/compare.test.ts`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/io/compare.ts src/io/compare.test.ts
git commit -m "feat(watch): pick the block a notice opens at from what changed"
```

---

### Task 3: The service keeps the landing and links to it

**Files:**
- Modify: `server/src/records.ts` (`ShareRecord`, `TeamVersion`)
- Modify: `server/src/shareRecords.ts` (to and from Firestore: around lines 220, 242, 255, 269, 282)
- Modify: `server/src/service.ts` (PUT body around 587–640; history around 130; one version around 160; head; `WatchingRow` and `watchingList` around 685–705; `notifyHooks` around 666)
- Test: `server/src/service.test.ts`, `server/src/shareRecords.test.ts`

**Interfaces:**
- Consumes: the PUT body gains `landing?: { diagram: string; block?: string }`.
- Produces:
  - `ShareRecord.landing?: { diagram: string; block?: string }` and `TeamVersion.landing?: { diagram: string; block?: string }`.
  - The head, history, one-version and `GET /me/watching` answers each carry `landing` when one was kept, and leave it out otherwise.
  - `export function noticeLink(origin: string, name: string, landing?: { diagram: string; block?: string }): string`: `${origin}/#s=${name}`, plus `&d=<diagram>`, plus `&b=<block>` when there is one, each `encodeURIComponent`ed.

- [ ] **Step 1: Write the failing tests**

```ts
it('keeps a landing sent with a publish and gives it back with the head, the history, the version and the Watching row', async () => {
  // publish v2 with landing { diagram: 'top', block: 'queue1' } as the existing publish tests do
  // expect head.landing, history[1].landing, version(2).landing and the watching row's landing all to equal it
})

it('drops a landing whose ids are not plain ids, and still publishes', async () => {
  // landing { diagram: '<script>', block: 'x'.repeat(500) } → 200, and no landing on the head
})

it('answers no landing for a version published before landings', async () => {
  // a version appended with no landing → head and history carry no `landing` key
})

describe('noticeLink', () => {
  it('links to the top without a landing', () => {
    expect(noticeLink('https://sruja.ai', 'teamhook000001')).toBe('https://sruja.ai/#s=teamhook000001')
  })
  it('links to the diagram and block of a landing', () => {
    expect(noticeLink('https://sruja.ai', 'teamhook000001', { diagram: 'top', block: 'queue1' })).toBe('https://sruja.ai/#s=teamhook000001&d=top&b=queue1')
  })
})

it('tells a channel the link to where it changed', async () => {
  // publish with a landing and a hook wired → the posted text's last line is noticeLink(..., landing)
})
```

Plus a `shareRecords.test.ts` case: a landing written and read back is equal, and a document without one reads back with none.

- [ ] **Step 2: Run them to see them fail**

Run: `cd server && npx vitest run src/service.test.ts src/shareRecords.test.ts`
Expected: the new cases FAIL.

- [ ] **Step 3: Implement**

- Accept a landing only when `diagram` and `block` (if given) each match `^[A-Za-z0-9_-]{1,100}$`. Anything else means no landing; the publish itself is never refused for it.
- A first make keeps no landing.
- Store the landing on the link doc and the version doc inside the existing `publishVersion` transaction, beside `summary`.
- `notifyHooks` builds its link with `noticeLink(env.APP_ORIGIN ?? 'https://sruja.ai', name, landing)`.

- [ ] **Step 4: Run the server tests and typecheck**

Run: `cd server && npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add server/src/records.ts server/src/shareRecords.ts server/src/service.ts server/src/service.test.ts server/src/shareRecords.test.ts
git commit -m "feat(share): a team link keeps where each version changed, and its notice links there"
```

---

### Task 4: The app sends the landing at publish and reads it back

**Files:**
- Modify: `src/io/share.ts` (`sendTeamShare`, `TeamHead`, `TeamVersionInfo`, `fetchTeamVersion`, `Watching`)
- Modify: `src/panels/ShareDialog.tsx` (`publishTeamUpdate`, around lines 116–140)
- Test: `src/io/share.test.ts`, `src/panels/share.test.tsx` (wherever `publishTeamUpdate` is already tested)

**Interfaces:**
- Consumes: `landingBlockOf` and `Landing` (Task 2); the server's `landing` fields (Task 3).
- Produces:
  - `sendTeamShare(id, share: TeamShare & { note; summary; lastSeen; landing?: Landing }, idToken)`: the body carries `landing` when one is given.
  - `TeamHead`, `TeamVersionInfo`, the one-version reply and `Watching` each gain `landing?: Landing`. A reply without one, or with one that does not match `{ diagram: string; block?: string }`, reads as having none.

- [ ] **Step 1: Write the failing tests**

```ts
it('publishes the landing of the first added block on the main diagram', async () => {
  // base version has blocks api, db; the drawing as it stands adds queue1
  // stub fetch; run publishTeamUpdate; read the PUT body
  expect(body.landing).toEqual({ diagram: mainDiagramId, block: 'queue1' })
})

it('publishes no landing when nothing structural changed', async () => {
  // only positions moved → body has no `landing` key
})

it('reads a landing on the head, the history and the Watching list, and ignores a malformed one', async () => {
  // fetch stubs answer landing { diagram: 'top', block: 'q' } and, separately, landing: 42
})
```

`mainDiagramId` is the `id` of `diagrams[0]` in `useDiagrams.getState().toTeamJson()`, the same entry `mainModelOf` reads its model from.

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/io/share.test.ts src/panels/share.test.tsx`
Expected: the new cases FAIL.

- [ ] **Step 3: Implement**

In `publishTeamUpdate`: work out the diff once, use it for both `summarizeChanges` and `landingBlockOf`, and send `landing: { diagram: mainDiagramId, ...(block ? { block } : {}) }` only when the diff has a structural change (a block id, or removed blocks). Otherwise send none. Keep the landing in `setTeamLinkRecord` beside the summary.

- [ ] **Step 4: Run the tests and the check**

Run: `npm run check`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add src/io/share.ts src/io/share.test.ts src/panels/ShareDialog.tsx src/panels/share.test.tsx
git commit -m "feat(watch): a publish says where it changed"
```

---

### Task 5: The Watching row, the bar and History open where it changed

**Files:**
- Modify: `src/io/startup.ts` (extract `landAt` from `followPageLinks`, lines 62–79)
- Modify: `src/panels/MyLinks.tsx` (the Watching `onOpen`, around line 248; `WatchingRows` passes the row, not only its id)
- Modify: `src/panels/VersionBar.tsx` (`VersionBarFor`'s `openLatest` and `openVersion`)
- Test: `src/io/startup.test.ts`, `src/panels/MyLinks.test.tsx`, `src/panels/VersionBar.test.tsx`

**Interfaces:**
- Consumes: `Landing` (Task 2); `landing` on `Watching`, `TeamHead`, `TeamVersionInfo` (Task 4).
- Produces: `export async function landAt(here: Landing): Promise<void>` in `src/io/startup.ts`. It does what `followPageLinks` does today after a share opens: map `here.diagram` through `localIdOf`, open it if it is not open, and select `here.block` if it is on it. It keeps today's two toasts for a missing diagram or block. `followPageLinks` calls it.

- [ ] **Step 1: Write the failing tests**

```ts
// startup.test.ts
it('lands on the diagram and selects the block a landing names', async () => { /* … */ })
it('lands on the diagram with nothing selected, and says so, when the block is gone', async () => {
  // selection empty; toast 'That block is not in the diagram the link named.'
})
it('follows a page link to its landing as before', async () => { /* the existing &d=&b= behaviour, now through landAt */ })

// MyLinks.test.tsx
it('opens a watched link at the landing of its latest version', async () => {
  // a Watching row with landing { diagram: 'top', block: 'q' }; press it; expect landAt called with that landing after openShared
})
it('opens a watched link at the top when its latest version has no landing', async () => { /* landAt not called */ })

// VersionBar.test.tsx
it('opens the latest beside this one at its landing', async () => { /* head.landing → after opening beside, block selected in the new diagram */ })
it('opens a version from History at that version\'s landing', async () => { /* versions[i].landing */ })
```

- [ ] **Step 2: Run them to see them fail**

Run: `npx vitest run src/io/startup.test.ts src/panels/MyLinks.test.tsx src/panels/VersionBar.test.tsx`
Expected: the new cases FAIL; the existing page-link test still passes.

- [ ] **Step 3: Extract `landAt` and call it from the three places**

For opening beside: the version opens as a new diagram with new ids, so `landAt` must be called with the landing's diagram id mapped the same way that open maps file ids (via `localIdOf`, after the open has registered the mapping). If opening beside does not register file ids today, make it do so; that is part of this step.

- [ ] **Step 4: Run the tests and the check**

Run: `npm run check`
Expected: PASS.

- [ ] **Step 5: Try it end to end**

Run the service locally (see `docs/sharing-deploy.md`) and `npm run dev`. Publish a team link with the orders example, add a queue, and publish again with a note. From a second signed-in browser profile that watches the link, open the link from the Watching row, from the bar on an older copy, and from History. Expected: each lands on the main diagram with the queue selected and centred. Then remove the queue and publish again: opening version 2 from History selects the queue, and opening the latest lands on the diagram with the toast.

- [ ] **Step 6: Record and commit**

Add the build-status row and the decisions entry ("notices open where it changed: the landing is chosen at publish, kept with the version, and followed by every way in").

```bash
git add src/io/startup.ts src/io/startup.test.ts src/panels/MyLinks.tsx src/panels/MyLinks.test.tsx src/panels/VersionBar.tsx src/panels/VersionBar.test.tsx docs/build-status.md docs/decisions.md
git commit -m "feat(watch): every way into a new version opens where it changed"
```

---

### Task 6: The watcher review page, for the owner's sign-off

No code. The deliverable is `docs/superpowers/reviews/2026-12-15-watcher-three-moments.md`, with screenshots in `docs/superpowers/reviews/images/`. It uses the orders example only, never Samvit.

**Files:**
- Create: `docs/superpowers/reviews/2026-12-15-watcher-three-moments.md`
- Create: `docs/superpowers/reviews/images/*.png`

- [ ] **Step 1: Make the scene**

With the service running locally: open the orders example ("A checkout, all the way down"), make a team link, add one queue (Outbox, written to by the payments service), and publish with the note "Payments now writes to the outbox." Wire a test chat channel if you have a webhook to hand; otherwise call `hookMessage` with the same inputs in a scratch script and quote its text.

- [ ] **Step 2: Capture each moment**

Capture the publish sheet with its preview; the Watching row in My links, with the dot; the chat post text; and the newer-version bar on an older copy. Use the light theme at laptop width, plus one at the narrowest breakpoint for the bar.

- [ ] **Step 3: Write the page**

For each moment, put the screenshot beside the brainstorm's sketch (`docs/superpowers/specs/2026-12-15-navigator-watcher-ux-brainstorm.md`, "The watcher, moment by moment"), then a numbered list of proposed word changes, each written as **now** → **proposed** with a one-line reason. Lead with the summary: quote it exactly as `summarizeChanges` produced it and judge it by spec 20's test ("does it read as a person would write it?"). Say plainly where it already passes. Note where a moment misses "Open where it changed ›" and point to Tasks 3–5.

- [ ] **Step 4: Commit and hand to the owner**

```bash
git add docs/superpowers/reviews/
git commit -m "docs: the watcher's three moments, for the owner's sign-off"
```

The owner marks each proposal agreed or not. The agreed ones become a follow-up plan.

---

### Task 7: Draft the Samvit map (private)

No code, and nothing from this task enters the repo. Work in a folder outside the repo (for example `~/workspace/tanuh/samvit-map/`).

- [ ] **Step 1: Read the platform**

Read the READMEs, deploy configs and service entry points of `samiksha`, `ocs-highrisk-inference`, `tanuh-data-lake`, `tanuh-deidentifier`, `tanuh-odk`, `tanuh-avni-client`, `infra` and `tanuh-samvit` under `~/workspace/tanuh/`. Note each service, job and store, what calls what, which calls wait for an answer, and which repo and team each belongs to.

- [ ] **Step 2: Draw three levels in Sruja**

The levels are system context (Samvit and the people and systems around it), containers (its services, jobs and stores), and components for at least two containers, including one on the path from a screening to where its result is stored. Use blocks that `opens` the level below. Fill in About (owner, repository, runbook where one exists) on every service, job and store. Leave an open question wherever the repos did not say.

- [ ] **Step 3: Set checked dates honestly**

Mark as checked only what the owner confirms, so at least one diagram shows amber.

- [ ] **Step 4: Check it against the five skills**

Make sure each of the five skills in the design's table has a real answer in the map: a store a flow writes to, an owner with a runbook, a cross-level flow with at least one step that does not wait, a stalest diagram, and a deep block reachable from the top.

- [ ] **Step 5: Publish as a private team link and hand to the owner**

Publish it as a team link. The owner reviews and corrects it. Record the link in the owner's notes, not in the repo.

---

### Task 8: Samvit questions and watcher measures on the outside-testing page

Depends on Task 7, after the owner's corrections.

**Files:**
- Modify: `docs/evaluation/outside-testing.md` (the "System navigation task (spec 19)" section, line 145 onwards)

- [ ] **Step 1: Write the five Samvit questions**

Write one question per skill in the design's table, each answerable in the corrected map. Keep the original orders wording in the section, marked as the version for the orders example, and add the Samvit set beneath it, headed "On the Samvit platform (Tanuh's internal pilot)". Name no secrets, hosts or people. Teams and service names are fine; the questions themselves stay generic enough to sit in a repo heading toward open source.

- [ ] **Step 2: Add the watcher measures**

Under a new heading "Watching (spec 20)", add: team links published more than once, watchers per link beyond the owner, notices opened against notices sent, and unsubscribes plus channels switched off (more than one in ten means noise). Add the two-week question: "did anyone learn of a change to a system they depend on from Sruja, before it surprised them?"

- [ ] **Step 3: Add the tester rule**

Testers come from inside Tanuh, outside the Samvit team. Record the time to each answer and every wrong turn.

- [ ] **Step 4: Commit**

```bash
git add docs/evaluation/outside-testing.md
git commit -m "docs: Samvit wayfinding questions and the watcher's measures for the pilot"
```

Then the owner recruits five testers and runs the round. What they trip on becomes the next plan.
