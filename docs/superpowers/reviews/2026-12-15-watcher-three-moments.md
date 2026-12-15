# Review: the watcher's three moments

Captured on 15 December 2026 against the built app (including deep links from Tasks 3–5), on the orders example (`Orders system example`) with one added queue (**Outbox**, written to by **Orders API** via `sends`) and the publish note `"Payments now writes to the outbox."`.

Nothing in the copy was changed here: this page puts the built words and screens beside [the brainstorm](../specs/2026-12-15-navigator-watcher-ux-brainstorm.md) for the owner's sign-off.

## First: the summary (`summarizeChanges`)

Quoted verbatim as `summarizeChanges` produced it on the orders example with **Outbox** added:

```text
+ Outbox (queue)
+ Orders API → Outbox
1 settled · 1 new: "What happens if the write and the event disagree?"
```

**Judgement against spec 20's test ("does it read as a person would write it?"):**

**It already passes on the first two lines, and nearly passes on the third.** `+ Outbox (queue)` and `+ Orders API → Outbox` are terse, readable, and free of internal ids. Notice `Orders API → Outbox` omits `(sends)` because `summarizeChanges` only prints `connection.label` (human label), not the `interaction` verb (`sends`/`calls`/`writes`); for a new queue edge with no manual label, an engineer still reads `+ Orders API → Outbox` clearly, though appending the interaction when no label is set would match the brainstorm's `+ Payments service → Outbox (sends)`. On the third line, `"1 settled · 1 new: …"` is compact, though without naming *which* question settled (here **Orders API** gained a second outgoing path or changed the review, while writing to a queue beside **Orders DB** triggered the dual-write question `"What happens if the write and the event disagree?"`).

---

## Moment 1: the publish moment

### Built screen (light theme, 1440×900)

![Publish update in the Share sheet](images/moment-1-publish.png)

### Brainstorm sketch

```text
Publish update to Orders platform
What changed, in a line: [Payments now writes to the outbox.    ]
Watchers will be told:
  + Outbox (queue)
  + Payments service → Outbox (sends)
  2 questions settled · 1 new: "What happens if the outbox is full?"
                     [Publish]
```

### What already passes

- One note field (`140` characters max, placeholder `"What changed, in a line"`), one primary button (`Publish update`), and a live bulleted preview of the exact lines watchers will receive.

### Proposed word and surface changes

1. **now** `Share a link` (dialog title when already on a team link) → **proposed** `Publish update to <title>` (when an existing team link is open, or keep `Share a link` with a clear section heading `Publish an update`) — *Reason:* right now the publish form sits beneath **My links**, **Watching**, the mode radio cards, **Title**, **How long the link works**, and **The link**, pushing **Publish update** below the initial scroll fold on a 900 px laptop screen.
2. **now** `Note` (label above `#share-note`) → **proposed** `What changed, in a line` (with placeholder e.g. `e.g. Payments now writes to the outbox.`) — *Reason:* `"Note"` is generic; putting the prompt in the visible label tells the owner what the line is for before they type.
3. **now** `What your team will be told:` → **proposed** `Watchers will be told:` — *Reason:* matches `"Watchers"` across the rest of the UI (`Watch` / `Watching`) and reminds the owner that only watchers (and channels) hear it, not the whole company.
4. **now** `Team links last 90 days by default. Publishing restarts that.` → **proposed** Keep when `teamDays === 90`, or read `Works for ${teamDays} days. Publishing restarts that.` — *Reason:* if the owner chose `30 days` or `365 days` in the dropdown above, saying `"90 days by default"` right below it reads as contradictory.

---

## Moment 2: the notice (Watching row + chat post)

### Built Watching row in My links (light theme, 1440×900)

![Watching row with unread dot in My links](images/moment-2-watching.png)

### Built chat post (`hookMessage`, from `server/src/service.ts`)

```text
Orders system example — version 2 by asha@tanuh.example
Payments now writes to the outbox.
+ Outbox (queue)
+ Orders API → Outbox
1 settled · 1 new: "What happens if the write and the event disagree?"
https://sruja.ai/#s=bK43dV6FzLg0PLon&d=dmxoksfi6k74lt&b=queue2
```

### Brainstorm sketch

> **Orders platform** — v9, Asha — Payments now writes to the outbox.
> + Outbox · + Payments → Outbox · 1 new question
> Open where it changed ›

### What already passes

- The chat post is five-second skimmable: title, version, author, one-line note, structural summary lines, and a direct link at the end.
- **Deep links (Tasks 3–5):** the chat post now ends with `https://sruja.ai/#s=...&d=...&b=queue2`, and clicking the Watching row now opens the link and lands directly on the changed block (`landAt`).

### Proposed word and surface changes

5. **now** Chat post last line is the bare URL `https://sruja.ai/#s=…&d=…&b=…` → **proposed** Keep the bare URL on Slack/Teams/Google Chat (plain webhook text renders URLs as clickable links without Markdown syntax quirks across the three platforms), or prepend `Open where it changed: https://…` on the last line — *Reason:* bare URLs don't tell a reader in a busy channel that the link jumps straight to the changed block rather than the top of the system.
6. **now** Chat post header `Orders system example — version 2 by asha@tanuh.example` → **proposed** `Orders system example — v2 by asha@tanuh.example` (or display name if present) — *Reason:* `v2` matches the brainstorm's skimmable header and saves horizontal space on mobile notifications.
7. **now** Watching row renders multiline `one.summary` inside `<span className="share__row-note">`, which collapses `\n` into spaces (`+ Outbox (queue) + Orders API → Outbox 1 settled · 1 new: …`) → **proposed** Join lines with ` · ` (`one.summary.split('\n').filter(Boolean).join(' · ')`) — *Reason:* joining lines with a middot keeps the compact single-paragraph layout while separating each change cleanly instead of running `+ Orders API → Outbox` into `1 settled`.
8. **now** Watching row shows `version 2` and a dot, without the publish note (`Payments now writes to the outbox.`) → **proposed** Show `v2` and, when `one.note` is added to `/me/watching` later (optional), lead with the note before the middot summary — *Reason:* the owner wrote a one-line summary in plain English specifically for Moment 2, and right now Watching only shows the structural diff.

---

## Moment 3: the return (newer-version bar)

### Built bar at laptop width (light theme, 1440×900)

![Newer-version bar at 1440x900](images/moment-3-return-laptop.png)

### Built bar at narrowest breakpoint (light theme, 375×812)

![Newer-version bar at 375x812](images/moment-3-return-narrow.png)

### Brainstorm sketch

> A newer version, 9, was published on 14 Dec: Payments now writes to the outbox. **Open it beside this one** · **Watch**

### What already passes

- The bar copy itself is calm, clear, and non-blocking: `"A newer version, 2, was published on 15 Dec: Payments now writes to the outbox."` with **Open it beside this one**, **Watch**, and **History**.
- **Deep links (Tasks 3–5):** pressing **Open it beside this one** or a row in **History** now opens that version beside the current copy and lands directly on the changed block (`landAt`).

### Proposed word and layout changes

9. **now** `Open it beside this one` (button label) → **proposed** `Open where it changed` (or `Compare with v2` / `Open v2 beside`) — *Reason:* at `375 px` wide (`moment-3-return-narrow.png`), `"Open it beside this one"` wraps onto two lines inside a fixed-height button (`--control-m`), clipping vertically; a shorter label fits on one line and also signals the deep link.
10. **now** **Layout defect seen in `moment-3-return-laptop.png`:** at `1440×900`, `.versionbar` is covered across the canvas by the `.workspace` / `.palette` / `.inspector` layers, leaving only `"A newer"` on the far left and `"it b"` on the far right visible → **proposed** Give `.versionbar` proper row stacking / `z-index` above the panels/canvas (and keep it in normal flex flow above `.statusbar` so `.workspace` shrinks above it) — *Reason:* a teammate returning on a laptop currently cannot read or click the newer-version bar at all.
11. **now** **Layout defect seen in `moment-3-return-narrow.png`:** at `375×812`, the floating `.canvas-play` pill (`Place an order 3`) overlaps the top of `.versionbar`'s **Open it beside this one** button → **proposed** Place `.versionbar` in flow outside `.workspace` (above `.statusbar`), or offset `.canvas-play` upward when `.versionbar` is visible — *Reason:* the primary action on the bar is partially covered by the scenario play pill on phones.
