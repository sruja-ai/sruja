# Accessibility audit: the interactive components against WCAG 2.2 AA

The systematic check issue #160 asks for: every interactive component of `src/panels` and
`src/canvas` inventoried, an automated pass first, then by hand what automation cannot. Nothing
here is fixed in this audit; each confirmed failure is named in [Follow-ups](#follow-ups) with the
suggested issue title, and the human decides on filing.

- Audited at: 2026-12-17, branch `a11y/audit`, at `origin/main` (`90f7e13`).
- Automated pass: axe-core 4.14.1 driven by Playwright (Chromium, headless) against the built app,
  scanning 8 states: the main canvas, the Library dialog open, the More sheet open, the shortcuts
  sheet open, the review panel open, present mode, the Map tab, and the properties panel's diagram
  page. Rules: all `wcag2*` A/AA tags plus `best-practice`.
- Manual pass: keyboard-only walks (real key events), focus order and return, names and roles,
  error announcements, contrast computed from the style tokens for all three themes (light, dark,
  projector), and an emulated forced-colours pass (headless Chromium `forced-colors: active`).
- The keyboard findings of today's persona walk (issue #139) are built on, not redone; the fixes
  that came from them (#168) are re-verified at main in [Verified fixes](#verified-fixes).

## Inventory

Every rendered interactive component, grouped by where it stands. "Pass" means the checks in this
audit found nothing to record against it; findings are numbered and detailed below.

### Chrome around the canvas

| Component | Files (per-form split of #182) | Result |
| --- | --- | --- |
| Top bar: Undo, Redo, Share/Publish, Present, Review panel, Edit/View toggle | `panels/Toolbar.tsx`, `panels/IconButton.tsx` | Pass. Icon-only controls labelled (`aria-label`), toggles say `aria-pressed`. |
| The way here: Up, crumb buttons, the "…" fold menu | `Toolbar.tsx` (`Crumbs`) | Pass. Menu rows take arrows and start focused; Escape hands the keys back to the fold. |
| System switcher (bar and map) + its menu, new and rename boxes | `panels/SystemSwitcher.tsx` | Pass in full size. The compact initials trigger has a finding (F4). |
| Diagram name button (opens the Library), where-it-lives line, copy-link icon | `Toolbar.tsx` (`NameBlock`), `panels/whereItLives.ts` | Pass, except the copy-link icon's focus indicator (F7). |
| More sheet (rows, View fold, theme and scope choices, Challenges page, shortcuts page) | `panels/MoreMenu.tsx`, `panels/more.ts`, `panels/Popover.tsx`, `panels/popover.ts` | Pass. Opens from its button, Escape returns to it; radio choices labelled by their section. |
| Keyboard shortcuts sheet | `panels/HelpSheet.tsx` | Pass (`?` opens it; the page is announced). |
| Library dialog: New, same-packs arrow, Open a file, On this device rows, per-row actions menu, rename box, delete confirm, My links, Examples | `panels/Library.tsx`, `panels/MyLinks.tsx`, `panels/SampleList.tsx` | Pass (the focus walk was already correct; re-verified). The duplicate banner while it stands open is A3. |
| Palette: Blocks/Map tabs, names toggle, search, block items, starters, likely-next, packs footer | `panels/Palette.tsx` | Pass on names and click-to-add; the tablist's keys are F5. |
| Map panel: filter box, tree rows (twisty, name, actions menu, rename box) | `panels/MapPanel.tsx`, `panels/MapTreeRow.tsx`, `panels/MapRail.tsx` | Tree keys and roles pass; the row menu's keyboard path is F6; the compact rail's initials are F4. |
| Inspector: Review/Properties/Flows/Challenge tabs and their panels | `panels/Inspector.tsx`, `panels/Findings.tsx`, `panels/FindingCard.tsx`, `panels/FlowsPanel.tsx`, `panels/BlockForm.tsx`, `panels/NoteForm.tsx`, `panels/LinkForm.tsx`, `panels/SharedForm.tsx`, `panels/DiagramPage.tsx`, `panels/ChallengePanel.tsx` | Tabs follow the APG pattern (roving tabindex, arrows, `aria-controls`). The why-toggle's size is F11; heading order is A5. |
| Status bar: counts, review count, overlaps, packs, Documentation/Source links, Legend toggle, zoom | `panels/StatusBar.tsx` | Pass. Links say "(opens in a new tab)"; the Legend is `aria-pressed`. |
| Version bar | `panels/VersionBar.tsx` | Pass. |
| Toasts | `panels/Toasts.tsx` | Live region stands from load and announces politely; errors announce politely too (F8). |
| Present bar (the presenting chrome) | `panels/PresentBar.tsx` | Names, roles and step keys pass; nothing moves the keys into it when the talk starts (F1). |
| Tour bar (first visit) | `panels/TourBar.tsx` | Pass. |
| First-visit tips bar: "New system", "Put the tips away" | `panels/Tips.tsx`, `panels/tips.ts` | Pass. A labelled section holding two labelled controls — a text button and a labelled icon button — both plain Tab stops ahead of the panels. |
| Shared dialog primitive (trap, Escape, focus return) | `panels/Dialog.tsx`, `panels/focusTrap.ts` | Pass (#143 trap). Its `<header>` adds a second banner landmark while any dialog stands open (A3). |
| Shared popover primitive | `panels/Popover.tsx`, `panels/popover.ts` | Pass. |
| Form fields | `panels/fields.tsx` | Labels wrap their inputs; problems are `role="alert"`. The segmented radio group is unnamed (F12). |

### Canvas

| Component | Files | Result |
| --- | --- | --- |
| Canvas surface (`main`, `tabIndex=-1`) and the drawing: block, group and note nodes, rename box, opens markers, resize, edges with words | `canvas/Canvas.tsx`, `canvas/nodes/*`, `canvas/edges/*`, `canvas/keyboard.ts` | Pass. Nodes and connections are tabbable with names (a connection says what it is and how many questions it holds); the keyboard table moves, renames, nudges, and opens the selection's menu. |
| Play button (canvas corner) | `canvas/PlayButton.tsx` | Pass. |
| Selection bar (floating over a selection) | `canvas/SelectionBar.tsx` | Pass. |
| Context menu (right-click or the menu key on a selection) | `canvas/ContextMenu.tsx`, `canvas/contextMenuItems.ts` | Pass — the `ContextMenu` key opens it from the keys. |
| Quick-add box | `canvas/QuickAdd.tsx` | Pass (focus return re-verified; #168). |
| Tool hint, question tip, recording banner, legend panel | `canvas/ToolHint.tsx`, `canvas/QuestionTip.tsx`, `canvas/RecordingBanner.tsx`, `canvas/LegendPanel.tsx` | Pass. |

### Dialogs and sheets (all on the shared `Dialog`)

`ShareDialog`/`ShareSheet`, `PublishSheet`, `LinkSettings`, `ExportDialog`, `DescribeSheet`
(three tabs — same tablist deviation as F5), `TidySheet`, `SequenceSheet`, `PolicySheet`,
`CustomBlocksSheet`, `CompareDialog`, `DeleteDialog`, `RemoveDialog`, `MoveDialog`,
`StaleTabDialog`, `DriveSaveDialog`, `DetailDialog`, `SearchDialog`, `MigrationReport`,
`CrashBoundary` (`role="alert"`). All pass their own structure; the shared banner finding A3
applies to each while it stands open.

## Automated pass (axe-core 4.14.1, Chromium)

Eight states scanned; the deduplicated rule violations, with the elements axe named:

| # | Rule (impact) | Element(s) | States where it fired | WCAG |
| --- | --- | --- | --- | --- |
| A1 | `region` (moderate) | `h1.visually-hidden` ("Sruja"), `.app__foot` (version + status bars) | every state; in present mode only the `h1` | 1.3.6 (best practice) |
| A2 | `target-size` (serious) | `.finding__why-toggle.link-button` ("Why this question" in each review card) — measured ~18px tall | canvas, Library, More, shortcuts, Map, properties | 2.5.8 |
| A3 | `landmark-no-duplicate-banner`, `landmark-unique` (moderate) | `.topbar` and the open dialog's `.dialog__header` (a bare `<header>` inside a `role="dialog"` `div`, which is not a sectioning ancestor, so it maps to a second banner) | Library dialog open — every dialog-based dialog does the same | best practice |
| A4 | `label-content-name-mismatch` (serious) | `.system-switcher__trigger.is-compact` — visible text "OR", accessible name "System: Orders" | Map tab, properties (the map rail is what renders there) | 2.5.3 |
| A5 | `heading-order` (moderate) | `.form-section__title` (h3) in the properties diagram page — the page jumps h1 → h3 with no h2 between | properties diagram page | 1.3.1 / best practice |

Counted as the issue asks: 5 unique violation rules; 18 rule-in-state hits over the 8 states;
every other axe rule passed, including `color-contrast` on the rendered text of every state.
The review-panel state is the one missing from A2's list because the harness's press on the
"Review panel" button is a toggle and left the panel closed for that scan: no finding cards were
on the page, so the rule had nothing to measure (the cards were on the page for the other states,
whose default layout opens the panel).

## Manual pass

### Keyboard-only operation

The walks: Tab order from page load; Library, More, shortcuts and a map row menu opened, walked
and closed by the keys; present mode entered, stepped and left by the keys; the quick-add box
opened from the canvas and closed; the tree walked by arrows, Home/End and typeahead.

What passed:

- Tab order from load reads in eye order: system switcher, diagram name, where-it-lives line,
  copy link, Undo, Redo, Present, Review panel, More, palette tabs, palette items, then the
  canvas, the review panel, the status bar. Nothing unreachable, nothing trapped.
- The Library dialog: the card takes the focus first, Tab cycles inside, Escape returns the keys
  to the opener (the diagram-name button). Already correct; re-verified.
- The More sheet and the map's row menu: first row focused on open, arrows walk, Escape puts it
  away and the row or the button takes the keys back.
- The map tree: one Tab stop per tree (roving tabindex), arrows move and fold, Enter opens,
  Home/End jump, letters typed walk the names, Escape hands back.
- Present mode: Space steps, `←` steps back, Escape leaves; the ticks carry
  `aria-current="step"`.
- The quick-add box: arrow keys walk the list, Enter adds, Escape closes.

Findings (F9 and F10 were folded into A3 during drafting; the numbering skips):

- **F1 (Moderate, WCAG 2.4.3 Focus Order): a talk starts with the focus nowhere.** Pressing Enter
  on "Present a scenario" clears the bar, the panels and the status bar and shows the present bar,
  but moves the focus to nothing: `document.activeElement` is `body`. A keyboard or screen-reader
  user is not told the talk started, and the first Tab lands in the canvas nodes, not the bar.
  Repro: focus the Present button, press Enter, read the focus. Fix shape: focus the bar (or its
  first control) when `startTalk` runs, as the Library dialog focuses its card.

- **F6 (Moderate, WCAG 2.1.1 Keyboard, partial): the map tree's row menu has no keyboard way in.**
  A row's actions (Rename, Show block in parent, Delete diagram) sit in the menu behind the row's
  `…` button, which is `tabIndex={-1}`, and `treeKey` offers no key that opens the menu: the only
  ways in are a pointer right-click (`onContextMenu`) or the platform menu key, which fires
  `contextmenu` only on Windows/Linux. Rename and delete exist elsewhere (Library, switcher), but
  "Show block in parent" is this menu's alone. Repro: focus a tree row, press every key the tree
  answers — no key opens the menu. Fix shape: give `treeKey` a menu command (the canvas answers
  `ContextMenu` for its selection already).

- **F5 (Moderate, WCAG 4.1.2 / APG deviation): two tablists do not follow the tabs pattern.** The
  palette's Blocks/Map tablist and DescribeSheet's three tabs are plain buttons with `role="tab"`
  and `aria-selected`: no arrow keys (ArrowRight on the Blocks tab moves neither focus nor
  selection — verified), both tabs are always Tab stops, and no `aria-controls`/`tabpanel`
  wiring. The Inspector's tablist does all three and is the pattern to copy. Not a hard failure
  (Tab and Enter operate everything); recorded because screen readers announce a tablist whose
  keys do nothing.

### Names, roles and speech input

- **F4 (Serious, WCAG 2.5.3 Label in Name): the compact system switcher's initials are not in its
  name.** In the map rail the trigger reads "OR" on the page and "System: Orders" to tools: the
  visible text is not contained in the accessible name, so speech-input users who say "O-R" get
  nothing (axe `label-content-name-mismatch`). Repro: switch the palette to the Map tab as a rail,
  inspect the `is-compact` trigger. Fix shape: include the initials in the name ("System: Orders
  (OR)") or label from the initials themselves.
- **F12 (Moderate, WCAG 4.1.2): the segmented radio groups are unnamed.** `Segmented` in
  `fields.tsx` renders `role="radiogroup"` with no accessible name; the review's scopes ("This
  diagram / Whole system"), the export's format and the size choices are announced as a bare radio
  group. Repro: with a screen reader, focus the review panel's scope control — it says "radio
  group" with no name before announcing "This diagram, radio button, checked". Fix shape: take a
  `label` prop like the other fields, or `aria-label` at the call sites.
- Everything else passed: icon-only controls carry `aria-label` and, where they toggle,
  `aria-pressed`/`aria-expanded`/`aria-haspopup`; dialogs are `aria-modal` cards labelled by their
  title with the trap working; sheets are non-modal `role="dialog"` labelled for ears; the tree
  speaks `aria-level`/`aria-expanded`/`aria-selected` with named twisties; canvas nodes and
  connections have names that carry the question counts; the hidden `h1` stands once.

### Error announcements

- **F8 (Moderate, best practice): error toasts announce politely.** The toasts region is
  `role="region" aria-label="Messages" aria-live="polite"`, standing from page load (so additions
  announce), and each toast is dismissible by a labelled close button. But an error and a success
  announce with the same politeness, and the tone rides on an `aria-hidden` icon, so ears hear no
  difference. Repro: trigger a failing action (a save or a link refusal) next to a succeeding one
  and listen to both announcements — identical politeness, the tone said by a hidden icon only.
  Fix shape: `role="alert"` (or `aria-live="assertive"`) on the error items.
- What passed: field problems are `role="alert"` (`fields.tsx`); the palette's "No block matches"
  and the map filter's "No diagrams match" are `role="status"`; the present bar's caption is
  `aria-live="polite"` and steps announce; toasts stand down entirely during a talk and return
  after, by design.

### Contrast (computed from the tokens, all three themes)

Method: WCAG ratios computed from the hex values in `styles/tokens.css` for every pair the
interface paints text and essential non-text with. Rendered-text axe `color-contrast` passed in
all eight states; the pairs below are where the numbers fall short.

- **F2 (Serious, WCAG 1.4.3/1.4.11): the "team" group colour does not read on the light canvas.**
  A group's title text inherits `--group` (`nodes.css`), and `--group-team` is `#d98e04` in the
  light theme: **2.48:1** against the canvas — the exact figure for the title text (needs 4.5:1).
  The band's border draws the same token weaker still, at 55% over transparent
  (`color-mix(in srgb, var(--group) 55%, transparent)` in `nodes.css`), so it renders lighter
  than 2.48:1 and misses the 3:1 non-text line by more. The projector theme's `#a86a00` lands at
  4.44:1 — a marginal text fail; dark passes. Repro: make a group of kind "team" in the light
  theme and read its title on the canvas. Fix shape: darken the light token (the projector one
  too), as the other group colours were tuned.
- **F3 (Moderate, WCAG 1.4.11 non-text): the quietest icons fall under 3:1 in the light theme.**
  `--ink-400` (`#98a2b3`) paints the chevron on the diagram-name button, the fold arrows and the
  empty-state icon: 2.58:1 on white. Dark (3.41:1) and projector (4.97:1) pass. `--ink-400` is
  never used for text, so 1.4.3 is not in play. Repro: in the light theme, inspect the diagram
  name's chevron (or the properties panel's empty-state icon) and compute its colour against the
  white panel — 2.58:1, under the 3:1 line. Fix shape: one step darker in the light theme.
- What passed, for the record: every text token pair is at or over 4.5:1 in all three themes —
  ink-900/700 on panel, the quiet ink-500 on panel, raised and panel-quiet (4.68:1 at the lowest,
  light), toasts (14.8:1), badges on their colours (4.5:1 or better), the primary button's
  on-accent at 4.51:1, the accent focus ring at 4.51:1, and the canvas edges at or over 3:1
  (except the decorative grid dot). Disabled ink-300 is exempt and listed nowhere as the only
  reading of a control.

### Forced colours

No `forced-colors` stylesheet exists. An emulated pass (`forced-colors: active`, headless
Chromium) reads legibly end to end: text falls to CanvasText on Canvas, borders survive, the
canvas drawing and panels keep their layout, and the keyboard focus outline (an `outline`, which
forced colours keep, recoloured) survives on every control that does not suppress it. The one
casualty is F7 below. A run on a real Windows high-contrast setup was not possible in this
tooling and remains to be done; nothing else is recorded from the emulation.

- **F7 (Moderate, WCAG 2.4.7): the copy-link icon has no visible focus.** `.topbar__line-icon`
  sets `outline: none` on `:focus-visible` and shows only a `--panel-quiet` background, which is a
  1.05:1 step from the bar it sits on — effectively invisible normally, and in forced colours the
  background is forced equal, leaving nothing at all. Repro: press Tab until the link mark at the
  end of the where-it-lives line takes the focus — nothing visibly changes; the same walk under
  forced colours leaves the icon indistinguishable from its rest state. The neighbouring
  `.topbar__line` and `.topbar__crumb` suppress the outline too but add an underline, which reads.
  Fix shape: give the icon an underline or a ring like the switches' focus styles.

### Target sizes (the recorded, unresolved decision)

- **T1 (recorded, unresolved — design decision pending): the 32px controls against the 44px
  aim.** The tokens put controls at 24/28/32px on a fine pointer, and 44px only under
  `pointer: coarse`. The 24px floor of WCAG 2.5.8 AA is met everywhere except F11; the 44px aim
  (2.5.8 AAA, and the tokens' own comment says "where a finger is the pointer") is met only on
  coarse pointers. The audit records this as it stands; raising the fine-pointer sizes is a design
  decision, not a conformance failure, and is left to the human.
- **F11 (Serious, WCAG 2.5.8): the review's why-toggle is under the 24px floor.** The "Why this
  question" link-button is ~18px tall with zero padding (axe `target-size`, serious). Repro: open
  the review panel with questions, measure the toggle under each card. Fix shape: min-height
  24px, or padding like the other link-buttons.
- Related, smaller: the present bar's "The end" tick is 12px wide and 24px tall — inside the AA
  rule only through the spacing exception, and below the 44px aim; the other ticks are 24px.

## Verified fixes

Each was re-checked at main before it was written as fixed.

- **The topbar line-row hidden on narrow view-only (#168) — fixed.** The rule still hides the row
  under 600px in view-only (`app-overlays.css`, `.topbar--viewing .topbar__line-row`), and the
  Library now carries the where-it-lives sentence for such a visit
  (`viewOnly && <p className="library__where">{said.words}</p>`), so the words are reachable.
- **Present-mode focus return (#168) — fixed, with the shape the review fold-in chose.** With real
  keys: Enter on "Present a scenario", then Escape — the opener button is unmounted while a talk
  is on (the page takes the bar away), so `stopPresenting` hands the keys to the canvas surface:
  verified `document.activeElement` is `main.app__canvas` after Escape. The keys are never left
  nowhere. (F1 above is the separate start-of-talk half: nothing moves the focus in.)
- **Quick-add focus return (#168) — fixed.** Escape and Enter-add both land the keys on
  `main.app__canvas`; verified with real keys in both exits.
- **Escape-from-present was the fixed defect — confirmed fixed** by the present-mode check above.
- **The Library dialog was already correct — confirmed**: the card takes the focus, Tab stays
  inside, Escape returns to the opener (verified live, and unchanged since #143's trap).

## Follow-ups

Confirmed failures, each with the suggested issue title. None filed by this audit; nothing fixed.

| Suggested issue title | Findings | Severity |
| --- | --- | --- |
| `a11y(present): move the keys into the present bar when a talk starts` | F1 | Moderate |
| `a11y(map): give the tree row menu a keyboard way in` | F6 | Moderate |
| `a11y(switcher): the compact initials must be part of the name (2.5.3)` | F4 | Serious |
| `a11y(fields): name the segmented radio groups` | F12 | Moderate |
| `a11y(tabs): follow the tabs pattern in the palette and describe tablists` | F5 | Moderate |
| `a11y(toasts): announce error toasts assertively` | F8 | Moderate |
| `a11y(groups): the team colour does not read on the light canvas` | F2 | Serious |
| `a11y(theme): raise the ink-400 icons to the 3:1 minimum in the light theme` | F3 | Moderate |
| `a11y(dialog): keep the card header from adding a second banner landmark` | A3 | Moderate |
| `a11y(app): put the hidden h1 and the app foot inside landmarks` | A1 | Moderate |
| `a11y(review): the why-toggle is under the 24px target floor` | A2/F11 | Serious |
| `a11y(present): the end tick rides the spacing exception — give it a real size` | T1-adjacent | Moderate |
| `a11y(topbar): show the focus on the copy-link icon` | F7 | Moderate |
| `a11y(properties): give the diagram page an unbroken heading order` | A5 | Moderate |
| `a11y(design): decide the fine-pointer control size — 32px now against the 44px aim` | T1 | Decision |
| `a11y(testing): a forced-colours pass on a real high-contrast setup` | Forced colours | Method |

## Method notes

- The axe run used a scratch harness outside the repo (axe-core via npx-style scratch install,
  Playwright from the repo's devDependencies); nothing was added to `package.json`.
- Keyboard evidence came from real key events (trusted input), not synthetic dispatch, except
  where noted; the in-app-browser pane went fullscreen once during the present-mode walk and was
  recovered by reloading — the headless run then proved the app's own Escape path under
  fullscreen, so nothing is recorded against the app for it.
- The audit changed no code; the only tracked change is this document.
