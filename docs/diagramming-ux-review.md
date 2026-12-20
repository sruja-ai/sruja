# Sruja diagramming experience — coding agent handoff

Reviewed 15 December 2026 against the local app. Repository HEAD at handoff was `3e42793`.

**Goal** — An engineer can sketch a backend, rearrange it, explain its connections, act on review questions and reopen the result without losing context. Start with P0.1. Work through the remaining items in small, independently testable changes. Treat the proposed UX changes as design recommendations and check them against the [spec](spec/README.md) and [design system](design-system.md).

## Product assessment

The dark canvas, consistent block colours, inline rename and local saving work well. The strongest moment was changing Orders API from one instance to two, seeing the review count fall from nine to eight and finding the edit intact after reload. Preserve that feedback loop.

The main obstacles to everyday use were inconsistent connection meanings, crowded diagrams and a review panel that obscured the work. The tool already helps with design discussions and teaching. Prioritize getting a readable, accurate drawing over adding new rule packs.

## P0 — Correctness and canvas usability

### [ ] P0.1 Give equivalent connections consistent meanings

In **Describe your system → Outline**, enter the following and accept the suggested types.

```text
Checkout API
  Payments DB
  Redis
  Stripe
  Kafka
```

The preview recognized a service, database, cache, external system and queue. All four resulting edges said the API calls and waits. Drawing a service-to-queue edge by hand produced “sends messages.” This changes which review questions fire.

[Outline creation](../src/model/fromOutline.ts) builds edges with empty properties. [Manual creation](../src/model/ops.ts) uses pack suggestions and normalizes the call type. [Connection interpretation](../src/model/connections.ts) falls back to the default interaction. [Dual-write detection](../src/packs/core/rules/dualWrite.ts) requires a database write and queue send.

**Implementation** — Extract shared connection defaults and apply them where intent is absent. Preserve explicit interactions, imported labels, IDs and saved diagrams. Audit Mermaid and deployed-file paths separately. Only the outline discrepancy was reproduced. Let users confirm ambiguous database reads and writes. A name alone cannot establish a write.

**Done when** — Manual and outline service-to-queue edges both send asynchronously and produce equivalent findings. Stripe can remain synchronous. Explicitly setting the database edge to write triggers the dual-write question alongside the queue send. Read-only access does not. Add coverage to [outline tests](../src/model/fromOutline.test.ts) and exercise the actual rule engine.

### [ ] P0.2 Keep the canvas usable beside Review

At 751 × 715, load Orders with Review open, then choose **Start from a blank canvas**. The floating inspector covered diagram nodes, instructions and part of the block-picker action. The tips referred to a blocks panel that was hidden. The header repeated the title and clipped its second line.

**Implementation** — Check the responsive CSS ([panels](../src/styles/app-panels.css), [overlays](../src/styles/app-overlays.css)), [empty canvas and controls](../src/canvas/Canvas.tsx) and [camera calculations](../src/canvas/focus.ts). Use the unobscured canvas area for fit, placement and empty-state content. Consider collapsing Review on a new blank diagram. Keep an obvious way to add blocks and reopen review.

**Done when** — At 751, 899, 900 and 1280 px wide, users can read the title, access the palette, add a block, reach all blank-state actions and see all nodes after Fit View. Check panel toggling with tips both open and dismissed. Preserve a manually chosen view where possible.

### [ ] P0.3 Investigate zoom after Tidy before changing camera logic

**Unconfirmed outside the in-app browser.** At an overridden 1280 × 800 viewport, create the billing diagram below. Run **More → Tidy diagram → Left to right**, undo, redo, then Fit View. The view briefly reached 100%, settled at 20% near the top left and persisted after reload. Resetting the viewport and fitting again recovered it.

**Done when** — Repeat at a native desktop size and with resize, waiting for animations to finish. Record the browser, canvas bounds, final zoom and positions. If reproducible, add a regression covering Tidy, undo, redo, fit and reload. Ensure the diagram stays visible and centered at a readable scale. If confined to the test environment, record that result and avoid speculative camera changes.

### [ ] P0.4 Make placement and routing leave enough room

**Billing fixture** — Start blank at 1280 × 800. Drag a Service left and Database upper right. Double-click to rename the service Billing API. Drag its handle to the database. Click Queue in the palette, move it below the database, connect the API to it and tidy left to right.

The click-added queue initially touched the API. After Tidy the horizontal gap was about 20 px. Review badges, arrowheads and the “sends” label competed for the same space. The outline fixture also showed multiple badges stacked along a shared route.

**Implementation** — Inspect [layout](../src/model/tidy.ts), [routing](../src/canvas/routing.ts), [overlap detection](../src/model/overlaps.ts) and [palette](../src/panels/Palette.tsx). Reserve space for edge decorations and handles. Keep intentional user positions and locked blocks stable.

**Done when** — Click-add leaves clearance around existing nodes. Both Tidy directions leave independently selectable edges, legible labels and accessible handles. Verify both fixtures at 100% and Fit View, with findings visible. Check the [export preview](../src/panels/ExportDialog.tsx) too. Extend layout and routing tests with these fixtures.

## P1 — Reduce friction while drawing

| Task | Proposed change and acceptance check |
| --- | --- |
| [ ] P1.1 Separate drawing, review and presentation | Make Design, Review and Present easy to find using existing controls where possible. A new blank diagram opens with drawing space and a visible question count. Opening Review or returning from Present preserves the diagram and selection. Keep review running in the background. |
| [ ] P1.2 Improve block discovery | In the [palette](../src/panels/Palette.tsx), expose labels and search where space permits. Keep compact mode available. A first-time user can find Service, Database and Queue without memorizing icons. Distinguish standalone add actions from connected suggestions for keyboard and screen-reader users. |
| [ ] P1.3 Put relevant fields first | In the [inspector](../src/panels/Inspector.tsx), place type-specific settings before optional links and ownership metadata. Following a single-instance warning should reveal Instances without scrolling past repository, docs and runbook fields. Preserve inline rename. |
| [ ] P1.4 Make findings easier to act on | In [Findings](../src/panels/Findings.tsx), show severity, target and question first. Expand details on demand. Keep comments and dismissal accessible. Link to the relevant field, distinguish defaults from user choices and use relevant examples such as duplicate emails for an email provider. Verify the Orders 9 → 8 workflow and undo. |

## P2 — Organization and delivery

- [ ] **Group boundaries.** In the billing fixture, Shift-select only the API and queue, then right-click → Group. The rectangle enclosed the unselected database while reporting two members. An overlap warning appeared. Make membership clear before and after grouping. Moving the group must leave the database independent. Check undo and redo. See [group operations](../src/model/groups.ts).
- [ ] **Nested diagrams and presentation.** Walk from Orders into the API diagram, return, then play a failure scenario. Verify breadcrumbs, selection, zoom and exit behavior. This is follow-up validation.
- [ ] **File and export round trip.** Download JSON, reopen it in a fresh workspace and compare names, positions, interactions, groups and review decisions. Compare SVG and PNG with the preview for clipped labels and legends. Check Mermaid output for interaction loss. The walkthrough covered browser persistence and export preview only. External sharing was not tested.

## Verification and handoff

The original frontend run passed 2,333 tests across 199 files and TypeScript checking. Those results predate implementation. Run the following from the repository root after changes.

```sh
npm test
npm run typecheck
npm run lint
npm run build
npm run smoke:chromium
```

For layout or camera changes, also run the Firefox and WebKit smoke scripts where available. Manually repeat the Orders, checkout and billing workflows. Capture before/after screenshots at narrow and desktop widths, including the settled viewport after layout. Record completed task IDs, changed files, check results and any unverified behavior in the pull request. Keep unrelated workspace changes out of the patch.
