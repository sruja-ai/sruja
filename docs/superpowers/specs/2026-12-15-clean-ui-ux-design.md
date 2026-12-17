# One place to find, review and share a diagram

Revised 16 December 2026 against [main at 54d2ee5](https://github.com/sruja-ai/sruja/commit/54d2ee5).
The original walkthrough used a 1440×900 window. This revision checks the source and tests.
The layouts below are proposals. Recheck the first-use experience in a browser before changing it.

## What remains

Start with the question a teammate has after editing a diagram. **Where did I save this, and can
the team see my changes?** Today Diagrams lists local work, Share contains My links and Watching,
and More repeats several actions. A local save and a team publish have different effects.

Give each job one primary place. The Library finds diagrams, the line under the name reports
save and publication state, and Share or Publish tells others. Keep drawing and review visible
together. Keep every current feature, its shortcuts and command search.

## Changes already on main

| Merged work | Preserve in subsequent changes |
| --- | --- |
| [#123](https://github.com/sruja-ai/sruja/pull/123) and [#126](https://github.com/sruja-ai/sruja/pull/126) | Map navigates the current system. Its narrow rail expands to a keyboard-accessible tree. Recent, Not linked and the owner filter are gone. Keep the assertions in `MapPanel.test.tsx`. |
| [#127](https://github.com/sruja-ai/sruja/pull/127) | Block settings precede links and ownership. Keep palette search, the names toggle and tips that adapt to the visible panels. Test the remaining first-use concerns in section 7. |

The [public diagrams proposal](2026-12-16-public-diagrams-proposal.md) awaits a product decision.
This plan keeps the existing encrypted and Workspace audiences, file formats, server permissions,
review rules and packs unchanged.

## Constraints

- Follow CONTRIBUTING.md. Use design tokens, preserve one undo step per diagram change and add
  none for navigation. Update the relevant tests, README and build-status rows with each change.
  Run `npm run check` and inspect the result at laptop and projector sizes for each UI change.
- Preserve the look-first phone layout and **Edit diagram** below 600 pixels.
- Gate sharing controls on `sharingOn()` and Drive controls on Drive availability. Keep anonymous
  links encrypted with the key in the URL and team links restricted to the maker's Workspace.
- Keep keyboard access and visible focus. Escape closes a sheet and restores focus to its opener.
  Verify a replacement works before removing an existing route to a feature.

## Guidelines this design follows

Well-known rules, each tied to the part of this design that answers it. A builder who is unsure how to
settle something left to them should settle it the way these say.

| Guideline | What it asks | Where this design answers it |
| --- | --- | --- |
| Nielsen: visibility of system status | Tell people what is going on, without their asking | Section 3, the "where it lives" line; the dot on Publish |
| Nielsen: recognition rather than recall | Show the options; do not make people remember them | Section 7, finding blocks at 1440; section 5, a block's questions beside its fields |
| Nielsen: consistency and standards | One thing, one name, one place | Sections 1, 2 and 6: the name once, one Library, no row in two menus |
| Nielsen: aesthetic and minimalist design | Every extra thing competes with what matters | Section 6, More in four headings; section 7, test a smaller tips card |
| Nielsen: error prevention | Stop the mistake before it happens | Section 4: the publish conflict warning stays; Stop sharing asks first |
| Nielsen: user control and freedom | A clear way out and back | Undo for every change (CONTRIBUTING.md); Escape closes every sheet this design adds |
| Jakob's law | People expect your app to work like the ones they already use | A labelled Share at the top right, a Library as the home of every file, `Ctrl/Cmd+K`, a visible Rename action (Figma, Miro, Excalidraw, Google Docs) |
| Hick's law | More choices, slower decisions | Section 4, Share asks one question with two answers; section 6 |
| Progressive disclosure (Nielsen Norman Group) | Common things first, the rest on request, never more than two levels deep | Section 5, collapsible About, Another diagram and Comments; section 4, Link settings apart from Share |
| Tesler's law | Complexity that cannot be removed is carried by the app, not the person | Section 4, the app works out who owns a link and what is not published |
| WCAG 2.2 AA, 2.5.7 dragging movements | Anything done by dragging can be done without | Connecting from the keyboard already exists; the Library and Share add no drag-only action |
| WCAG 2.2 AA, 2.5.8 target size | Targets at least 24 by 24 CSS pixels | Check the question badges on blocks and the × on review cards and Library rows |
| WCAG 2.2 AA, 2.4.11 focus not obscured | What has the keyboard's focus is never hidden | The first-use card and the Library sheet must not cover the focused element |
| GOV.UK Design System: "do less" | Build only what a real need asks for | A new feature serves one of the three jobs (keep, draw and review, tell), in a place that already exists |

## The design

The screen after this work, at 1440 wide:

```
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ ◆  Orders system ▾                                   ↶  ↷   ▶ Present   [ Publish • ]   ▣   ⋯ │
│    Team link · version 4 · 2 changes not published                                           │
├────────────────┬──────────────────────────────────────────────┬───────────────────────────────┤
│ Blocks │ Map   │                                              │ Review 9 │ Properties │ Flows │
│ ▢ Service      │                 canvas                       │                               │
│ ▢ Database     │                                              │                               │
│ …              │                                              │                               │
│ Packs: Core +2 │                                              │ Questions from Core, AWS ·    │
│                │                                              │ change packs                  │
├────────────────┴──────────────────────────────────────────────┴───────────────────────────────┤
│ 7 blocks · 6 connections · 9 questions        Shift+drag selects…     Docs · Source · Legend 87%│
└───────────────────────────────────────────────────────────────────────────────────────────────┘
```

### 1. The top bar

Left to right:

1. **The mark**, as today.
2. **The diagram's name, once**, as the button that opens the **Library** (section 2). Under it, one
   quiet line says **where it lives** (section 3). Open the Library with a click or Enter.
   Keep Rename in the row menu so opening and renaming never compete for the same click.
3. **The breadcrumb only when inside another diagram.** At the top level it is not drawn, so the name
   is not doubled. Inside, it reads `Orders system › Orders API, inside`, and the last part is the name
   button. Preserve sharing a link to the current location for keyboard and pointer users.
   Before removing the breadcrumb action, verify the replacement handles a diagram with no
   selected block as well as a specific block.
4. **Undo, Redo.**
5. **Present**, as today (only when there is a scenario).
6. **Share / Publish**, a labelled button, not an icon alone (section 4). Shown only where
   `sharingOn()`.
7. **Review panel** toggle, as today.
8. **More** (section 6).

**Packs leaves the top bar** (section 5), so the bar goes from eight buttons to seven.

Files: `src/panels/Toolbar.tsx`, `Toolbar.test.tsx`, the breadcrumb in the header (search for
"The way here", `aria-label` of the `nav`), `DiagramsMenu.tsx`.

### 2. The Library — one list of every diagram

Open the Library from the diagram name. It replaces Diagrams and brings My links and Watching
out of Share. Sort local diagrams by recent use and include diagrams outside any system.
Keep Map focused on navigating the current system.

```
Library                                                     [ New ]  [ Open a file… ]  [ Drive ]
──────────────────────────────────────────────────────────────────────────────────────────────
ON THIS DEVICE
  Orders system            open now     · Team link v4 · 2 changes not published      ⋯
  Orders API, inside       saved 10:40  · part of Orders system                        ⋯
  Payments sketch          yesterday    · only in this browser                         ⋯
MY LINKS                                                   (signed in as … · Workspace)  Sign out
  Orders system            Team · version 4 · works until 15 Mar                       ⋯
  Old checkout             Anyone with the link · works until 2 Dec 2027               ⋯
WATCHING
  ● Billing platform       version 7 · "the new worker" · not seen                    Open · Stop
EXAMPLES
  Orders system example · Orders on AWS · Orders on Azure · Booking service · GCP data lake
```

Rules:

- **On this device** is today's list from `DiagramsMenu.tsx` (`DiagramRow`), with the "where it lives"
  words of section 3 on each row. Show parent context where known. Keep every local diagram
  reachable even if its parent is missing or it appears in multiple systems.
- **My links** and **Watching** are today's `MyLinks` and `WatchingList` (`src/panels/MyLinks.tsx`),
  moved here unchanged in behaviour. Sign-in for sharing lives at the head of My links, as today.
  Shown only where `sharingOn()`.
- Each row's `⋯` holds that row's actions: open, rename, duplicate, delete (device rows); copy link,
  **Link settings…**, stop (link rows). **Link settings** is section 4's settings sheet.
- **Examples** are listed here and on the empty canvas, and nowhere else. More loses Examples.
- **The Library's head is the one home for starting and opening**: New (with "New with the same packs"
  under its small arrow), Open a file…, and Open from Google Drive… (where Drive is set up). Duplicate is
  in the row's `⋯`.
- **Saving and exporting the open diagram live in More → File only**: Download (or Save to …, with
  `Ctrl/Cmd+S`), Save to Google Drive… (where Drive is set up), and Export.
- **Mark as checked** is already in the diagram's Properties (`CheckedForm` in `Inspector.tsx`); only the
  Diagrams menu's copy goes.
- The Share sheet's count of unseen watched links (the `count` on More's Share row today,
  `unseenCount` in `src/panels/more.ts`) moves to a dot on the name button.

Verify a signed-out user can still open local diagrams while the service is unavailable.
An error loading watched links must leave local actions usable. Preserve unread counts in the
accessible label and clear them only under the existing seen rules.

### 3. "Where it lives" — the line under the name

One short line, worked out from what the app already knows (the file link in `src/io/files/links.ts`, read as `linkedFile` through `src/state/diagrams.ts`, the
share records in `src/io/shareRecords.ts` and `src/state/teamLinks.ts`, the save state in
`src/state/saving.ts`):

| State | Words | A click on it |
| --- | --- | --- |
| Kept in the browser only | Only in this browser | Opens the Library |
| Linked to a file | Saved to "orders.json" on Google Drive · or · on this computer | Saves now (`Ctrl/Cmd+S`) |
| Not saved (storage blocked) | Not saved — download a copy | Downloads |
| Has an anonymous link | Anyone with the link · changed since the link was made | Opens Share |
| Owns a team link | Team link · version 4 · 2 changes not published | Opens Publish |
| A copy of someone's team link | Copy of version 3 · version 4 is newer | Opens it beside this one (today's VersionBar action) |

It takes the place of "Saved in this browser" at the left of the status bar, so that word is said once.
The VersionBar (`src/panels/VersionBar.tsx`) keeps its bar above the status line for a copy that is
behind; this line is the short form of the same fact.

A save failure takes priority. Keep the file destination accessible when a diagram also has a link.
Show a change count only when the existing comparison supports it. Otherwise say "Unpublished
changes". If the latest version cannot be checked, show the last known version and say so.
Never infer that teammates have the latest changes from a successful local save.

### 4. Share and Publish

Use the same ownership and version checks as `ShareDialog.tsx`. Show **Publish** for a confirmed
owner of the active team link. Show **Share** for a teammate’s copy. Keep the source version
visible and offer the existing newer-version action. On another browser, use the diagram’s
origin and signed-in owner records. A matching title alone proves nothing. While signed out or
ownership is uncertain, offer sign-in through Share and withhold Publish. Recheck on account changes.

**Share** opens a short sheet that asks one thing: **who is this for?**

```
Share "Orders system"
  ○ Anyone with the link     A copy for whoever has it. Encrypted before it leaves this browser.
                             We cannot read it. It does not follow your changes until you update it.
  ○ My team                  Teammates signed in to your Workspace open it. Each publish is a new
                             version; teammates can watch it. We can read it.
                                                                    [ Cancel ]  [ Make the link ]
```

- Sign-in appears **inside the choice that needs it** (My team).
  Today's words for a personal account and an unsure Workspace stay.
- Default the title to the diagram name. Before making a team link, show the 90-day default
  and let the owner choose 30, 90 or 365 days. After creation show the link and **Copy link**.
- **Publish** (for a team link the person owns) opens a smaller sheet: the note ("What changed,
  in a line"), what watchers will be told, the conflict warning when someone published first, and
  **Publish**. This is the loop for keeping team diagrams current.
- **Link settings** opens from the Library row or Publish. Show the expiry and only the actions
  supported for that link, including channel tests and confirmed **Stop sharing** where available.
  Explain when a change to title or lifetime takes effect on the next publish. Preserve the option
  to share an encrypted copy even when the primary button says Publish.
- For anonymous links, "Update link" stays where it is today: the Share sheet says the diagram has
  changed since the link was made and offers **Update link**.

Files: split `src/panels/ShareDialog.tsx` into `ShareSheet` (the choice and the new link),
`PublishSheet`, and `LinkSettings`. The state and calls in `src/panels/share.ts`,
`src/io/share.ts` and `src/state/teamLinks.ts` stay; this is a move of UI, not of behaviour. The
`share-in-topbar` and `share-widgets-design-pass` designs of 14 December still hold for look and the
sign-in button.

### 5. The right panel: Review, Properties, Flows

- **Tabs, in this order: Review, Properties, Flows** (and Challenge first while a challenge runs, as
  today). Review comes first because it is the app's reason to exist.
- **Layers stops being a tab.** Its content (`src/panels/LayersPanel.tsx`) moves into **Properties when
  nothing is selected**, under a "Layers" section, collapsed when the diagram has none.
- **Properties when nothing is selected is the diagram's own page**, in this order: name; notes; **Packs**
  (today's `PacksMenu` content, as a list of switches with each pack's sample); Layers; "Checked by …"
  with **Mark as checked** (today's `CheckedForm`); the level (`LevelForm`). The "Nothing selected" words
  shrink to one line above it.
- **Packs are also reachable** from a line at the foot of the blocks panel ("Packs: Core +2 · change")
  and from the head of the review ("Questions from Core, AWS · change packs"). Both open the diagram's
  Properties at Packs. These are links to the one place, not copies of it.
- **Selecting a block still opens Properties**, but a block's Properties now **starts with its open
  questions**: a compact list of the cards the review asks of it, each with its fix hint, and the × to
  put it aside. Same for a connection (`LinkForm`). The list is the review's findings filtered by
  `targetId` (`Finding` in `src/rules/types.ts`).
- **No marking of single fields.** A `Finding` does not say which field it is about, and code
  rules could not say it either; marking fields would mean a change to the rule and pack format, which
  this work does not make. The questions at the top of the block, with their fix hints, are enough. (The
  existing `stateOf` in `BlockForm` only marks a field left at its default; it stays as it is.)
- Keep the existing block field order, including Group controls. Insert questions after the name
  and before settings. Make About, Another diagram and Comments collapsible, with the comment
  count visible. Show populated sections on first open. Preserve lock and read-only behaviour.
- Review stats (today a More page) moves to the **foot of the review**, beside "Design notes", as
  "What the review has asked, counted". Its download button stays.

### 6. More: four headings, no duplicates

```
FILE          Download (or Save to …)  Ctrl/Cmd+S · Save to Google Drive… · Export…
TOOLS         Describe a system · Tidy diagram · Compare designs · Compare with what is deployed… ·
              Check against a policy · Custom blocks
LEARN         Challenges · Keyboard shortcuts  ?
VIEW          Theme ▸ · Show or hide: blocks panel, review panel, mini-map, layer bands
```

- Remove duplicate actions only as their destinations ship. Keep starting and opening in Library,
  documentation in the status bar, Share on the top bar and review stats in Review. Keep Select
  everything available through the canvas menu and `Ctrl/Cmd+A`. Verify each route in view-only
  and editing modes where applicable.
- The "Advanced" fold goes: four short headings are easier to scan than a fold to open.
- Theme becomes one row that opens its four choices in place, so the menu is short.
- Files: `src/panels/more.ts` (`moreItems`, `MoreAction`), `MoreMenu.tsx`, their tests.

### 7. First use

Test a fresh profile at 1440×900 with Review open, then repeat in a narrow window and look-first
mode. Record whether a newcomer can find a named block using search or the names toggle, add it
without dragging and return to the system tree. Check that the example still fits after expansion.

Choose **Start from a blank canvas**. On success the tips should disappear, stay dismissed on
reload and leave focus on the drawing area. On cancellation keep the original diagram and tips.
Check for clipped text and covered controls. Fix any reproduced issue in `src/panels/tips.ts`,
`Tips.tsx` or the relevant styles. Try a smaller card only if the bar still obstructs work.
Compare names and icons at 1440 before proposing a breakpoint change. Preserve manual overrides.

## Delivery order

1. **Library and navigation** (sections 1–2). Move local diagrams, My links, Watching and the
   unseen count together. Remove duplicate opening actions once the Library works.
2. **Save and publication status** (section 3). Route actions to existing sheets first. Test
   blocked storage, file saves, offline status, an owner and a teammate with a stale copy.
3. **Share, Publish and Link settings** (section 4). Test conflicts, account changes, expiry,
   encrypted updates and stop sharing. Correct the README location and lifetime wording for each audience.
4. **Questions in Properties** (section 5). Cover blocks and connections. Correct the stale
   review comments entry in `docs/build-status.md` against the implemented comments feature.
5. **Panel navigation** (section 5). Move Packs, Layers and review stats. Verify both Packs links.
6. **More** (section 6). Audit remaining duplicates and check command search and shortcuts.
7. **First-use validation** (section 7). Record findings and implement only confirmed fixes.

## How we know it worked

- **Counting**: every row of the README's "Everything you can do" still has a way in, and names **one**
  place for it. No menu row appears in two menus. The top bar has seven buttons at most on a desktop.
- **A first-use test** with five people who have not seen Sruja, at 1440×900, unaided, each task
  timed. Done when four of five finish each task:
  1. Add a service and a database, connect them, and make one question go away.
  2. Say why a block has a question, and change the field that answers it.
  3. Find a diagram you drew yesterday.
  4. Share a diagram with your team; then change it and publish the change with a note.
  5. From a watched link with a newer version, open the newer one.
  6. Say, for the open diagram, whether your teammates have your latest changes.
- Task 6 is the test of section 3. If people cannot answer it from the screen, section 3 has failed.

## Left to the builder

- The Library's exact shape (large popover or side sheet), as long as it holds the four sections.
- The wording of each "where it lives" state and of "changes not published", held to the bar of the
  navigator-watcher design (a person would say it so).
- The look of the open-questions list in Properties, reusing the review card's parts.
