# Brainstorm: the UX of the navigator and the watcher

Recorded 15 December 2026, from a design discussion with the owner. This is a
brainstorm, not a design: nothing here is decided, and no code is proposed yet.
It reads beside [spec 19](../../spec/19-navigate-the-whole-system.md) (N, built)
and [spec 20](../../spec/20-watching-team-links.md) (W, not started).

> **Note, added the same day:** this brainstorm was written believing W was not started. In fact
> W.1–W.4 had just been built and merged (PR #116). Its watcher sections are superseded by
> [the design](2026-12-15-navigator-watcher-ux-design.md), which turns them into a review of what is
> built.

## The owner's worry

"Architecture navigator and watcher are big features, and they require very
good UI/UX — else they feel not useful."

The discussion agreed with the worry, and split it in two, because the two
features carry their UX risk in different places:

- **The navigator's risk is in the moving.** All of N's hard parts — stand-ins
  that follow, the tree read from `opens`, history — are invisible. What a
  person experiences is only: does going down a level feel like one place? Does
  peek help before I commit? Does search land me where I meant? If those are
  mediocre, the navigator is clicking markers with extra steps, and people go
  back to stale wikis. For N, the UI/UX *is* the feature.
- **The watcher's risk is not in screens at all.** Its visible UI is a button,
  a bar, a list, a message. What decides usefulness is whether owners publish
  (low friction) and whether summaries are worth reading (legibility), and
  whether notices stay few. A watcher that works and is ignored is dead.

## The thesis

Two lines, one per feature:

- **Navigator: find > browse, and the canvas stays the protagonist.** A
  navigator dies when its chrome competes with the diagram. Newcomers search;
  the map is for when you do not know what to look for. Every navigation
  surface is quiet, fast, and never takes over the screen.
- **Watcher: three moments, not screens.** The publish moment, the notice, and
  the return. Get those three right and the watcher needs almost no interface
  of its own.

## The navigator, surface by surface

### 1. The Map tab is a table of contents, not a takeover

Left panel, beside Blocks. The canvas stays visible behind it. Rows are
diagrams, not blocks; blocks live on the canvas. Each row carries its level,
its open questions, its staleness, and where the person is now:

```
▸ Orders platform      System context   ✓ 3 Dec
▾ Orders platform      Containers       ✓ 12 Nov
    ▸ Orders API       Components       ⚠ 2 questions · not checked 90d
    ▸ Payments service Components       ✓ 1 Dec
▸ Data lake            Containers       ✓ 8 Oct
─────────────────────────────────────
Owner: [All] [Payments team] [Platform]     ← filter chips, not a form
```

This is what N.2 built. The brainstorm adds two judgements: the owner filter is
chips in the panel, never a form; and amber staleness (N.5) belongs here, so
the map doubles as the system's health page — which is also what separates
Sruja from IcePanel and Structurizr.

### 2. ⌘K is the single most important surface

Newcomers do not browse trees; they search. One gesture finds any block,
diagram or question across the system and lands there, selected and centred:

```
⌘K  Search the system…                     orders
─────────────────────────────────────────
BLOCKS
  Orders DB        Payments service · Containers
  Orders API       Orders platform · Components
QUESTIONS
  "What if the queue is full?"   Orders API · Components
```

N.3 built the search; this brainstorm says it should be treated as the primary
way in, and be the first surface to polish. Results grouped blocks / diagrams /
questions, each row naming its diagram and level, each landing centred and
selected. In time it should also match owners and connection labels.

### 3. The zoom transition is the signature move

The 200 ms zoom into the block, the child growing out of where the block was
(N.2b), is what makes levels feel like one place rather than page loads. This
is where polish budget concentrates: it is the difference between "a tool" and
"a place". Nothing new to build; it is the first thing to tune against real use.

### 4. Peek and depth counts answer "what is down there?" before a commitment

Hover the marker 400 ms → a card with the rendered mini-diagram, name, level,
questions, owner (N.2b). The counts on markers ("2 levels · 3 questions") make
depth visible at a glance. Specced and built as proposed; kept here because
together with ⌘K and the transition it carries most of the felt quality.

### 5. Orientation everywhere

Disorientation is the number one killer of multi-level tools. The breadcrumb
carries the C4 label ("Orders API · Components"), the map keeps the current
diagram scrolled into view, Recent holds the last five. Built (N.2b); the bar
is that no one is ever more than one glance from knowing where they are.

## The watcher, moment by moment

### Moment 1: the publish moment

The owner must see what watchers will see, before sending. That preview is the
whole UX of W.1 + W.2:

```
Publish update to Orders platform
What changed, in a line: [Payments now writes to the outbox.    ]
Watchers will be told:
  + Outbox (queue)
  + Payments service → Outbox (sends)
  2 questions settled · 1 new: "What happens if the outbox is full?"
                     [Publish]
```

One note field, one button, under ten seconds. If the summary reads like
machine spam, the feature is dead no matter what else works — so `diffDesigns`
(W.2) should be judged by one test: does the summary of the order example with
one queue added read as a person would write it? Spec 20 already sets this
test; this brainstorm promotes it to the design's centre.

### Moment 2: the notice

Five-second skimmable, and it ends in a deep link to the *changed block*,
never the top of the diagram:

> **Orders platform** — v9, Asha — Payments now writes to the outbox.
> + Outbox · + Payments → Outbox · 1 new question
> Open where it changed ›

Never the diagram itself (W.4 already says so). Restraint rules carry over:
the app alone by default, the daily digest for every publish, **Publish and
notify** as the deliberate escalation the owner chooses.

### Moment 3: the return

A teammate comes back to a gentle bar, not a modal:

> A newer version, 9, was published on 14 Dec: Payments now writes to the
> outbox. **Open it beside this one** · **Watch**

Opening beside reuses the Compare sheet, extended with W.2's structural diff.
Watch sits on the bar, in the version list, and under the link in the Share
sheet (W.3). My links grows a Watching list: unread dots, a count on the
button — an inbox, with an inbox's discipline.

## The handshake

Watcher notices use the navigator's deep links (`&d=&b=`): a notice opens at
the block that changed, where peek, breadcrumb and trail are already waiting.
The watcher sells the navigator and the other way round. This is the one
cross-feature decision worth making deliberately, and early: it touches W.4's
message format and N.2b's link scheme, both of which are specified but not yet
built in W.

## Two ways to get there

| | Test and fix | Polish pass |
| --- | --- | --- |
| What | Run spec 19's outside test (five wayfinding questions, five testers, a three-level system they have never seen — Tanuh's own platform is the suggested first) and fix exactly where testers trip | Work through the surfaces above, tuning each against the bar, before any test |
| Cost | A test round plus targeted fixes | Weeks of tuning, some of it on things testers would not have tripped on |
| Risk | Fixes may chase one system's quirks | May perfect what was already fine and leave what blocks people |
| Suits | N, which is built | W, which is not built at all |

The recommendation: **test and fix for N, design tightly before building for
W.** N's UX exists; observation is cheaper than opinion about it. W's UX does
not exist, and its deciding surfaces are words (summaries, notices, the bar),
which are cheap to design and expensive to rebuild.

## The bar for "very good"

Not a vibe; the number already in the specs, gathered in one place:

- Nothing over 300 ms, and input is never blocked while a move plays.
- Search answers under 50 ms over 1,000 blocks across 50 diagrams.
- Peek within 400 ms of resting on a marker.
- Every move, the peek and the tour work from the keyboard alone; every
  control named for screen readers.
- All three themes and the five width breakpoints the design system holds.
- The summary of the order example with one queue added reads as a person
  would write it.
- Four of five first-time testers answer spec 19's five wayfinding questions
  unaided, inside fifteen minutes.
- Fewer than one in ten watchers unsubscribe (spec 20's noise line).

## What the owner decides

1. **The order of work.** Test-and-fix N first, then design W's three moments
   tightly and build W.1–W.3, stop, and let testers ask for W.4–W.5? Or run
   both tracks together?
2. **The handshake.** Notices deep-link to the changed block (`&d=&b=`) from
   the first W build, or plain link to the top and deep links come later?
3. **⌘K as primary way in.** Agree it is the first surface to polish, ahead of
   the map tab?
4. **The map as health page.** Amber staleness and owner filter chips live on
   the map tab, making it the system's health page as well as its contents?
5. **Mockups before words.** The discussion offered mockups of the five
   surfaces (map, ⌘K, publish sheet, notice, newer-version bar) in the tool's
   own visual language. Take them, or decide from text?
