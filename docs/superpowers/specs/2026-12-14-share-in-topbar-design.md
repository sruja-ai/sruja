# Share in the top bar — design

## Intent and why

Share is the headline of the deployed app — the whole share service exists for it — but the only way
in is More → Share: two clicks, and nothing on screen hints the feature exists. The top bar gains a
Share button, so the feature is one click and visible without hunting.

## Goals, non-goals, anti-goals

- Goal: a visitor sees Share in the top bar and reaches the "Share a link" dialog in one click.
- Non-goal: no change to the Share dialog itself; My links stays in More; no new UI patterns.
- Anti-goal: a Share button that appears when no share service is configured — it would lead to nothing.

## Constraints

- The top bar's stated aim is to stay quiet. One conditional button follows the precedent of
  "Present a scenario", which appears only when a scenario exists.
- Design system: lengths from tokens, icon at 16 like its neighbours (`IconButton`).
- Tests pin the bar's button lists; they are updated with the change, not bypassed.

## Approaches

- **A. Button in the top bar (picked).** One click; visible in view-friendly mode too, because
  anonymous links need no sign-in; gated on the share service being configured — the same condition
  the More row uses today.
- B. Highlighted first row in the More sheet — rejected: still two clicks, so discovery barely moves.
- C. Floating chip on the canvas — rejected: no floating-element precedent in the design system, and
  it competes with the canvas tools.

## The design

- `Toolbar.tsx` gains, after `PacksMenu` and before "Present a scenario":
  `{sharingOn() && <IconButton label="Share" onClick={() => carryOut('share')}><Share2 size={16} /></IconButton>}`
- The click reuses `carryOut('share')`, so the button behaves exactly like the More row: the sheet
  closes and the ShareDialog opens.
- The More sheet keeps its Share row; the test that asserts the sheet lists every hidden action stays.
- The icon is lucide's `Share2` at 16, like the other bar icons.

## Left to the builder

- Exact order in the bar: Packs → Share → Present → Review → (Edit/View switch on a phone) → More.
