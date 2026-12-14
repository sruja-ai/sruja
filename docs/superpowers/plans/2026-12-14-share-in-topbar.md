# Share in the Top Bar Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Share button in the top bar — one click to the "Share a link" dialog, shown only when the page has a share service.

**Architecture:** `Toolbar.tsx` renders an `IconButton` gated on `sharingOn()` (the same condition as the More sheet's Share row), calling `carryOut('share')` so the behaviour is identical to the menu row. No state, dialog, or sheet changes.

**Tech Stack:** React + TypeScript, vitest, lucide-react icons, design-system tokens via existing `IconButton`.

**Spec:** `docs/superpowers/specs/2026-12-14-share-in-topbar-design.md`

## Global Constraints

- Design system: every length a token; icon `size={16}` like the other bar icons (`IconButton`).
- The bar's stated aim is to stay quiet: Share is conditional, exactly like "Present a scenario".
- The More sheet keeps its Share row; the test asserting the sheet lists every hidden action must not change.

## Review Focus

- A page with no share service must show no Share button anywhere on the bar — pinned in Task 1's second test.
- View-friendly mode (and a phone) must still show Share — pinned in Task 1's placement assertion (the button sits outside the `!viewOnly` block, and the existing view-only test's list stays truthful with the service set).
- The More-sheet rows test scopes itself to the dialog (`rowLabels` slices after `role="dialog"`), so the new bar button must not leak into it — the unchanged test asserts exactly that.

---

### Task 1: Share button on the bar

**Files:**
- Modify: `src/panels/Toolbar.tsx` (imports; one conditional `IconButton` between the `!viewOnly` block and the Present conditional)
- Test: `src/panels/Toolbar.test.tsx`

**Interfaces:**
- Consumes: `sharingOn()` from `src/io/share.ts` (module state set by `shareServiceIs`); `carryOut(action)` from `./more.ts` — `'share'` closes the More sheet and opens the ShareDialog; `IconButton` from `./IconButton.tsx`.
- Produces: a bar button labelled `Share` (lucide `Share2`, size 16), rendered only when `sharingOn()`.

- [ ] **Step 1: Write the failing tests** in `src/panels/Toolbar.test.tsx` (inside the existing `describe`)

```tsx
  it('offers Share on the bar when the page can share, between Packs and Present', () => {
    shareServiceIs('https://share.example')

    const bar = barButtons(renderToStaticMarkup(<Toolbar />))

    expect(bar.indexOf('Share')).toBe(bar.indexOf('Packs') + 1)
    expect(bar.indexOf('Share')).toBe(bar.indexOf('Present a scenario') - 1)
  })

  it('offers Share in view-friendly mode too, and not at all when the page cannot share', () => {
    shareServiceIs('https://share.example')
    useUi.setState({ viewOnly: true })
    expect(barButtons(renderToStaticMarkup(<Toolbar />))).toContain('Share')

    shareServiceIs('')
    expect(barButtons(renderToStaticMarkup(<Toolbar />))).not.toContain('Share')
  })
```

- [ ] **Step 2: Run the tests to verify the new ones fail**

Run: `npx vitest run src/panels/Toolbar.test.tsx`
Expected: the two new tests FAIL (no `Share` on the bar); every existing test PASSES.

- [ ] **Step 3: Implement in `src/panels/Toolbar.tsx`**

- Extend the lucide import with `Share2`; add `import { sharingOn } from '../io/share.ts'` and `import { carryOut } from './more.ts'`.
- After the closing `)}` of the `{!viewOnly && (…)}` block, before the `{playable > 0 && (…)` block:

```tsx
        {/* Share is the app's offer to a stranger: on the bar where the page has a service to share through. */}
        {sharingOn() && (
          <IconButton label="Share" onClick={() => carryOut('share')}>
            <Share2 size={16} />
          </IconButton>
        )}
```

- [ ] **Step 4: Run the tests to verify they pass, with the untouched neighbours**

Run: `npx vitest run src/panels/Toolbar.test.tsx src/panels/more.test.ts src/wording.test.ts`
Expected: all PASS — in particular "lists in its More sheet every action it keeps out of sight" and the two button-list tests, unchanged.

- [ ] **Step 5: Commit and open the pull request**

```bash
git add src/panels/Toolbar.tsx src/panels/Toolbar.test.tsx docs/superpowers/specs/2026-12-14-share-in-topbar-design.md docs/superpowers/plans/2026-12-14-share-in-topbar.md
git commit -m "feat: offer Share on the top bar when the page can share"
git push -u origin feat/share-in-topbar
```

Open the PR against `main` with the design doc linked.
