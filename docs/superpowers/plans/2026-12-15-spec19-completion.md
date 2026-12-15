# Spec 19 completion (peek, copy link, browser checks, test system) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the spec-19 done-when gaps the owner's audit found: the peek card's missing owner, Space and long-press; copy-link under the breadcrumb with the share/no-share wording; Back/Forward smokes in Chrome and Firefox; the timed move and peek checks; a private-window copied-link check; the outside-testing system file; and the records corrected to say exactly what stands.

**Architecture:** All UI work is in the existing navigation surfaces (`OpensMarker`, `PeekCard`, `peek.ts`, `Toolbar`'s trail strip, `contextMenuItems`/`ContextMenu`). The browser smoke (`scripts/smoke-webkit.mjs`) is parameterized by browser and extended with a Back/Forward walk (already present for WebKit), a private-context copied-link check, and a timed perf pass against a seeded 300-block system in `localStorage`. A new example (`examples/payments-platform.json`) gives outside testers the three-level, About-bearing, dated system spec 19's testing section asks for.

**Tech Stack:** TypeScript, React 19, zustand v5, Playwright (webkit/chromium/firefox), vitest, GitHub Actions.

**Spec:** [docs/spec/19-navigate-the-whole-system.md](../../spec/19-navigate-the-whole-system.md) — the N.2b "Done when" list (lines 226–233), N.2's theme/viewport note, N.4's checkout scenario, N.6's "real public sample files" requirement, and the outside-testing section are the acceptance authority.

## Global Constraints

- Every task: `npm run check` green from the repo root before its commit (lint — the wording guard bans compliant/pass/fail/failure word-bounded in non-test sources — typecheck, all tests, build).
- House UI rules: every new control gets a name for screen readers; every key goes through the held-key test and is not read while typing or with a sheet open; reduced-motion is honored (spec 19 N.2b).
- The selector guard (`src/storeSelectors.test.ts`) fails on any `use(Diagram|Diagrams|Ui)` selector whose answer is a fresh literal — new selectors use `useShallow` or a kept constant.
- Smoke timing margins are the spec's: level move under 300 ms at 300 blocks on a development build (build with `--minify false` for the perf run); the peek delay stays 400 ms and the card must be visible shortly after. CI noise is handled by one retry, never by loosening the margin in the committed assertion.
- New dependencies: none. Playwright's chromium and firefox are installed in CI the way webkit already is (`npx playwright install --with-deps …`).

## Review Focus

1. **Space must not fire while typing or with a sheet open** — the house held-key rule; the peek's Space path goes through the same gate as `Shift+U`. (Task 1)
2. **Private window means isolated storage, not just a second page** — the copied-link check must run in a fresh Playwright context, and must assert the link opens without any localStorage the first context wrote. (Task 3)
3. **The share/no-share wording is one decision in two places** — context menu and breadcrumb must both derive the label from the same predicate, or they will drift. (Task 2)
4. **The perf margins are the spec's, measured on a development build** — a production build hides the very cost the done-when guards. (Task 4)
5. **The test system is for testers, not for CI** — it ships as an example the app lists, with About fields and checked dates a human can point at, not a fixture only code reads. (Task 5)

---

### Task 1: Peek card to spec (owner, Space, long press)

**Files:**
- Modify: `src/panels/PeekCard.tsx`, `src/canvas/nodes/OpensMarker.tsx`, `src/state/peek.ts`
- Test: `src/panels/PeekCard.test.tsx` (new, or extend the existing pattern for marker tests)

**Interfaces:**
- `beneathOf` (src/state/peek.ts) gains `owner: string` — the target diagram's About owner (`model.owner`, the N.5 field; empty string when absent). PeekCard renders an owner line only when non-empty.
- Space with the block selected shows the peek for the selected block's marker (same card, same Esc/click-away close). It goes through the held-key gate: not while typing, not while a sheet is open. Only one block's peek shows at a time.
- Touch long press shows it: a pointerdown on the marker starts a ~500 ms timer; movement or pointerup before it cancels; a long press shows the card (and does not open the diagram).
- The marker is focusable (`tabindex`, `aria-label` naming the block and that it opens a diagram) so keyboard-only users reach the Space path.

- [ ] **Step 1: Failing tests** — PeekCard renders the owner line when the target has one and nothing when not; OpensMarker wiring pins (source-read, house idiom): the Space key route and the long-press timer exist and both route to the same peek show as the pointer rest.
- [ ] **Step 2: Run** focused — FAIL. **Step 3: Implement.** **Step 4: PASS + `npm run check`.**
- [ ] **Step 5: Commit** `feat: the peek card says who owns the diagram, and opens from Space and a long press`

### Task 2: Copy link under the breadcrumb, with the share/no-share wording

**Files:**
- Modify: `src/canvas/contextMenuItems.ts`, `src/panels/Toolbar.tsx` (the trail/breadcrumb strip), `src/canvas/ContextMenu.tsx` (or where `copyLinkToHere` lives — it is called from ContextMenu.tsx:186)
- Test: `src/canvas/contextMenuItems.test.ts`, Toolbar's test (extend)

**Interfaces:**
- One predicate decides the label everywhere: a link to here exists only when the open diagram is served by a share (`linkToHere`-capable); without one the item reads **Share a link to here…** and its action opens the Share sheet (the handler already does this — only the label is static today). Both the context menu (contextMenuItems.ts:98) and a new item under the breadcrumb's last name in Toolbar's trail strip take the label from that one predicate.
- The breadcrumb item carries the same `aria` naming rule as every control.

- [ ] **Step 1: Failing tests** — the label predicate returns both wordings on the two sides; the trail strip renders the item under the last name; source pin: both places derive from the one predicate.
- [ ] **Step 2: FAIL. Step 3: Implement. Step 4: PASS + `npm run check`.**
- [ ] **Step 5: Commit** `feat: copy link to here sits under the breadcrumb, and says share a link when there is none`

### Task 3: The smoke speaks Chromium and Firefox, and checks a private window

**Files:**
- Modify: `scripts/smoke-webkit.mjs` → parameterized (keep the file; it becomes the browser smoke), `package.json` (`smoke:chromium`, `smoke:firefox` scripts), `.github/workflows/ci.yml` (chromium + firefox jobs mirroring the webkit job)
- Test: the smoke is its own evidence; CI runs it.

**Interfaces:**
- `SMOKE_BROWSER=chromium|firefox|webkit` (default webkit) picks the Playwright engine; the existing three checks (laptop, phone-touch, Back/Forward walk) run unchanged in each browser — that is the spec's "Tested in Chrome, Firefox and WebKit".
- New check: **a copied link opens in a private window.** In the Back/Forward walk's system, use the context menu's copy-link action, then open a *fresh Playwright context* (no shared storage — this is what "private window" means here) at the copied address, and assert it lands on the same diagram with the block selected. Do not assert against localStorage the first context wrote.
- Run locally as `npm run smoke:chromium` / `npm run smoke:firefox`; CI gains the two jobs with `npx playwright install --with-deps chromium firefox` respectively.

- [ ] **Step 1: Implement** the parameterization + the private-context check; run `SMOKE_BROWSER=chromium npm run smoke:chromium` (and firefox) locally — all checks hold in each engine.
- [ ] **Step 2: CI jobs** added, mirroring webkit's steps. **Step 3: `npm run check` green; push; CI green on the PR.**
- [ ] **Step 4: Commit** `test: the smoke walks Back and Forward in Chrome and Firefox, and a copied link opens in a private window`

### Task 4: The timed checks (level move, peek) on a development build

**Files:**
- Modify: `scripts/smoke-webkit.mjs` (the browser smoke gains a timed pass), `package.json` (`smoke:perf`), `.github/workflows/ci.yml` (run it in the chromium job, or a small `perf` job — implementer's pick, both fine)
- Create: a seeding helper that writes a 300-block two-diagram system into `localStorage` under the app's saved-diagrams key before load (the storage shape is `src/io/storage.ts`'s; read it first)

**Interfaces:**
- The perf pass builds with `--minify false` (spec: "on a development build"), serves `dist/`, seeds localStorage, reloads, then measures: marker click → the diagram beneath rendered, under 300 ms; hover start → peek card visible, under 400 ms of rest plus a small tolerance (the delay itself is the spec's 400 ms — assert visible by 400 ms after the delay elapses, i.e. `<= 700 ms` from hover start, and keep the committed margin at 700; the 300 ms move margin is asserted exactly, with one retry for CI noise).
- The seed is the fixture the perf run uses; it is not shipped as an example.

- [ ] **Step 1: Implement** the seed + timed pass; run `npm run smoke:perf` locally — both margins hold.
- [ ] **Step 2: CI** wiring; green on the PR. **Step 3: Commit** `test: the level move and the peek are timed, on a development build, at 300 blocks`

### Task 5: N.6 readers against real public sample files

**Files:**
- Create: three real public sample files, vendored with their source noted (a `docker-compose.yml` from Compose's own examples, a Kubernetes Deployment+Service manifest from kubernetes.io's docs, a Terraform plan/state JSON sample from HashiCorp's docs) — placed beside the reader tests
- Modify: the three deployed-reader test files (the readers live under `src/io/` beside the compare imports — the N.6 build-status row names them)

**Interfaces:**
- Each reader's test file gains one test: read the vendored real sample end to end and assert the blocks/connections it yields are sensible for that file (at least: no throw, more blocks than the trivial inline fixture yields, every block names a real resource from the sample). The files are committed with a header comment citing their origin and license.
- No network at test time: the samples are vendored, fetched once by whoever lands them.

- [ ] **Step 1: Vendor** the three samples with source citations. **Step 2: Failing tests** per reader against its sample — run, see the current failures or weak yields. **Step 3: Fix the readers only if a sample genuinely breaks one** (the audit's complaint was missing coverage, not broken readers). **Step 4: PASS + `npm run check`.**
- [ ] **Step 5: Commit** `test: the deployed readers are tried on real public samples`

### Task 6: The outside-testing system (examples/payments-platform.json)

**Files:**
- Create: `examples/payments-platform.json`
- Modify: the examples registry (`src/io/example.ts` — follow how `order-saga.json` is listed), `docs/evaluation/outside-testing.md` (the spec-19 testing tasks point at it)

**Interfaces:**
- Three levels or more (system context → containers → components, at least one further), a payments service whose About carries an owner and a runbook link (the N.5 fields), and diagrams with differing checked dates (the N.6 field). Registered so `?example=` opens it; nothing in CI depends on it.
- `outside-testing.md`'s spec-19 testing tasks name this example as the material.

- [ ] **Step 1: Author** the file (hand-written JSON in the schema; validate with `npm run schema`'s validator as the format page says). **Step 2: register + point the doc at it. Step 3: `npm run check`.**
- [ ] **Step 4: Commit** `feat: a payments-platform example for the outside testers`

### Task 7: The records

**Files:**
- Modify: `docs/spec/19-navigate-the-whole-system.md` (header line 3), `docs/build-status.md` (the N.2/N.2b/N.4/N.6 rows), `docs/decisions.md` (under the navigation decisions, one paragraph: the peek delay stays 400 ms and the done-when "within 400 ms" is read as "visible right when the rest elapses"; the perf margins are asserted on a development build)

- [ ] **Step 1:** The header states exactly what stands after this plan (all of N.1–N.6 built, with the audit's gaps closed); the build-status rows lose their "still want a look" hedges that this plan closed (Map themes/narrow windows stay hedged — this plan does not cover them). **Step 2: `npm run check` + `cd server && npm test`.** **Step 3: Commit** `docs: spec 19's records say what stands after the completion pass`

## How we know it works

Against a PR deploy of this branch: Back and Forward walk a three-level system in Chrome, Firefox and WebKit; a copied link opens in a fresh private context on the right block; the level move beats 300 ms at 300 blocks on the development build; a peek appears after its 400 ms rest and says the owner; the breadcrumb's last name offers copy-link, or "Share a link to here…" when nothing is shared; the payments-platform example opens with `?example=` and gives the testers their three levels, owner, runbook and dates.
