# Design: one place for each thing — a cleaner interface, and a home for every kind of diagram

Written on 15 December 2026 for the coding agent, from a walk through the running app at 1440×900 and a
read of the code. The owner asked for every feature to stay, for the app to be easy and obvious to use,
and for diagrams kept by one person, by a team and for the public to be easy to keep up to date.

Calls marked **(my call)** were made by the writer of this page, not the owner. The owner can overturn
any of them; until then, build them as written.

## Intent

Sruja grew one surface per feature. Each surface is good on its own, but together they make a newcomer
look in several places for one thing, and they leave nobody sure where the real copy of a diagram is.
This design gives every feature **one** place, chosen by the job a person came to do:

1. **Keep** a diagram: find it, open it, know where it lives.
2. **Draw and review** it: add blocks, set what the rules read, answer the questions.
3. **Tell** others: present it, share it, publish an update.

Nothing is removed. Things move, merge, or lose a second copy.

## What is wrong today (found on 15 December)

Seen in the app:

- **The top bar has eight buttons on a desktop** (Diagrams, Undo, Redo, Packs, Share, Present, Review panel,
  More), plus the breadcrumb's own "Share a link to here…".
- **The diagram's name is on the top bar twice**: in the breadcrumb on the left ("Orders system example ·
  Containers", with "Share a link to here…") and again as the Diagrams button beside it.
- **The same action lives in two or three menus.** Download and Export are in More and in Diagrams.
  Examples are in More, in Diagrams and on the empty canvas.
- **"Where are my diagrams?" has four answers**: the Diagrams menu, the Map tab (which also lists
  "Recent" and "Not linked"), and My links and Watching, which are inside the Share sheet.
- **The Share sheet does everything at once** (`src/panels/ShareDialog.tsx`, 1,020 lines): My links with
  sign-in, the choice of who can open it, title, how long it works, the link, the note of what changed,
  what watchers will be told, a conflict warning, and adding webhook channels.
- **What the rules read is far down a block's properties.** The order in `BlockForm`
  (`src/panels/Inspector.tsx`) is Name, Notes, Layer, Another diagram, Appears in, About (Owner,
  Repository, Docs, API, Dashboard, Runbook), Group, then the pack's properties (Instances, Stateless,
  Autoscaling, Who may call it, Numbers), then Comments. The fields that settle questions are below six
  link fields.
- **Selecting a block takes the panel away from Review** (`select` in `src/state/ui.ts` sets
  `tab: 'properties'`), and the Properties tab does not show that block's questions, so the question
  and the field that answers it are never on screen together.
- **At 1440 wide with the review open, the blocks panel is icons only** (`src/panels/Palette.tsx`,
  the rail rule). The empty canvas says "Drag a block from the left", where nothing is named.
- **Packs is a top-bar button**, though packs only change which blocks and which questions there are.
- **Layers is a tab of its own** for a setting most diagrams never use.
- **A two-line tips bar** sits across the whole window on a first visit and pushes the canvas down.

Bugs seen on the way (fix them first, each small):

- **B1.** With the blocks panel as a rail, the Map tab draws its text one word per line, unreadable.
- **B2.** "Start from a blank canvas" opens a blank canvas but leaves the tips bar, and its own button, on
  show.
- **B3.** After B2, the tips bar's first words were cut off at the left edge ("d a block").
- **B4.** The link lifetimes are told two ways: the README says a link works for a year, and team links
  default to 90 days (30, 90 or 365). Say each kind's lifetime once, the same way, in the sheet and in
  the README.

## Goals

- Each feature reachable from **one** primary place, plus its key and the search box (`Ctrl/Cmd+K`).
- A person can always tell, without opening anything, **where the open diagram lives** and whether
  others have the latest of it.
- Keeping a team diagram up to date is **edit → Publish**, the same loop every time.
- A diagram can be made **public**: read by anyone, always the latest, with no expiry while kept.
- A block's questions and the fields that answer them are **on screen together**.
- First use: the blocks panel names its blocks, and nothing covers the canvas but one small card.

## Non-goals

- New review rules, packs or blocks.
- Changing the file format, other than the share record's audience (below).
- Embedding a live picture in other sites (README, Confluence). Later, if the owner asks; the public
  link below makes it possible because the server can read a public diagram.
- Email for watchers (W.5). It stays where spec 20 put it.
- A redesign of the canvas, the nodes or the colours.

## Anti-goals

- A feature that can no longer be found. Every row of the README's "Everything you can do" must still
  have a way in after this work; the README is updated to say where.
- A second copy of a menu row "for convenience". One place, plus the key and search.
- A top bar busier than today's (eight buttons on a desktop). The target is seven.
- Wording that reads like machine output, or any verdict word (CONTRIBUTING.md: "No verdict words").
- Losing the canvas to chrome on a laptop screen.

## Constraints (from the project)

- **One change per pull request**, `npm run check` green after each, and look at it in the browser at a
  laptop window and at projector size (CONTRIBUTING.md).
- **One undo step per change** through `commit` in `src/state/store.ts`. Moving UI must not add undo
  steps.
- **Look from tokens only** (`src/styles/tokens.css`); `system.test.ts` fails on hand-written values.
- **Tests pin strings and button lists** (`Toolbar.test.tsx`, `MyLinks.test.tsx`, the More tests,
  `wording.test.ts`). Update them with each change; never bypass them.
- **The README's tables and `docs/build-status.md` are the product's manual.** Each PR updates the rows
  it moves. Two rows are already wrong; fix them in the first PR: `build-status.md` says "2.8 review
  comments: Not built", but comments are built and in the inspector; and the README says Share is
  under More, but it has been on the top bar since the share-in-topbar design of 14 December.
- **Phones** (under 600 wide) keep their look-first mode ("Edit diagram"). Nothing here may break it.
- **Share is shown only where a share service is set up** (`sharingOn()` in `src/io/share.ts`). Every
  place below that offers sharing keeps that condition.
- **Anonymous links stay sealed** with the key in the link (spec 18). Team links stay readable by the
  server and limited to the maker's Workspace.

## Guidelines this design follows

Well-known rules, each tied to the part of this design that answers it. A builder who is unsure how to
settle something left to them should settle it the way these say.

| Guideline | What it asks | Where this design answers it |
| --- | --- | --- |
| Nielsen: visibility of system status | Tell people what is going on, without their asking | Section 3, the "where it lives" line; the dot on Publish |
| Nielsen: recognition rather than recall | Show the options; do not make people remember them | Section 8, block names at 1440; section 5, a block's questions beside its fields |
| Nielsen: consistency and standards | One thing, one name, one place | Sections 1, 2 and 6: the name once, one Library, no row in two menus |
| Nielsen: aesthetic and minimalist design | Every extra thing competes with what matters | Section 6, More in four headings; section 8, the tips bar becomes a card |
| Nielsen: error prevention | Stop the mistake before it happens | Section 4: the publish conflict warning stays; Stop sharing asks first |
| Nielsen: user control and freedom | A clear way out and back | Undo for every change (CONTRIBUTING.md); Escape closes every sheet this design adds |
| Jakob's law | People expect your app to work like the ones they already use | A labelled Share at the top right, a Library as the home of every file, `Ctrl/Cmd+K`, double-click to rename (Figma, Miro, Excalidraw, Google Docs) |
| Hick's law | More choices, slower decisions | Section 4, Share asks one question with three answers; section 6 |
| Progressive disclosure (Nielsen Norman Group) | Common things first, the rest on request, never more than two levels deep | Section 5, collapsible About, Another diagram and Comments; section 4, Link settings apart from Share |
| Tesler's law | Complexity that cannot be removed is carried by the app, not the person | Section 4, the app works out who owns a link and what is not published |
| WCAG 2.2 AA, 2.5.7 dragging movements | Anything done by dragging can be done without | Connecting from the keyboard already exists; the Library and Share add no drag-only action |
| WCAG 2.2 AA, 2.5.8 target size | Targets at least 24 by 24 CSS pixels | Check the question badges on blocks and the × on review cards and Library rows |
| WCAG 2.2 AA, 2.4.11 focus not obscured | What has the keyboard's focus is never hidden | The first-use card and the Library sheet must not cover the focused element |
| GOV.UK Design System: "do less" | Build only what a real need asks for | A new feature serves one of the three jobs (keep, draw and review, tell), in a place that already exists |

Not adopted: Material Design and Apple's Human Interface Guidelines as wholes. Sruja has its own design
system, with tokens a test enforces; one of their patterns can be borrowed where it helps, not the
system.

## Approaches considered

| | A. Group by job (picked) | B. Modes (Draw / Review / Present) | C. Tidy in place |
| --- | --- | --- | --- |
| What | Keep today's frame (blocks left, canvas, panel right). Give each feature one home by the job it serves; merge the four "where is it" lists into one Library. | A switch on the top bar changes the whole screen per mode. | Remove the duplicates and fix the bugs; leave the structure. |
| Good | Little to relearn; most moves are small PRs; fixes the "where does it live" problem at its root. | Each screen is very simple. | Cheapest. |
| Bad | Several PRs; the Share and Library work is real work. | Breaks the core loop: a question disappearing as you draw is the point of the app, and needs drawing and review on one screen. | Leaves the four lists and the Share sheet as they are, which is the main problem for teams. |

**Picked: A** (my call, following the owner's ask for no lost features and an easy UI). B fights the
product's own loop. C does not touch team and public upkeep.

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
   quiet line says **where it lives** (section 3). Click the name to open the Library; double-click
   to rename (today's rename stays available in the Library row and with Enter).
3. **The breadcrumb only when inside another diagram.** At the top level it is not drawn, so the name
   is not doubled. Inside, it reads `Orders system › Orders API, inside`, and the last part is the name
   button. "Share a link to here…" leaves the bar: the block's right-click menu already offers it, under
   the same label (`copyLinkLabel`, `src/canvas/contextMenuItems.ts`).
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

The Library replaces the Diagrams menu and takes in My links and Watching from the Share sheet, and the
"Recent" and "Not linked" lists from the Map tab. It is a large sheet (the size of today's Diagrams
menu or larger; a full-height side sheet is fine — **left to the builder**), opened from the name.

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
  words of section 3 on each row. A diagram another one opens is shown as "part of …" and indented
  under it; the Map tab still draws the full tree.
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

Map tab after this: only the tree of the open system, its owner filter and the amber "not checked for
90 days" marks. "Recent" and "Not linked" go, because the Library holds them **(my call)**.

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
| Owns a public link | Public · version 2 · up to date | Opens Publish |
| A copy of someone's team or public link | Copy of version 3 · version 4 is newer | Opens it beside this one (today's VersionBar action) |

It takes the place of "Saved in this browser" at the left of the status bar, so that word is said once.
The VersionBar (`src/panels/VersionBar.tsx`) keeps its bar above the status line for a copy that is
behind; this line is the short form of the same fact.

"Changes not published" counts what the publish summary already counts (the lines "Watchers will be
told" in `ShareDialog.tsx`). The exact count wording is **left to the builder**, held to the
navigator-watcher design's bar: it must read as a person would say it.

### 4. Share and Publish — one question, then one action

The top-bar button reads **Share** until the open diagram is a team or public link the person owns;
then it reads **Publish**, with a dot while there are changes not yet published.

**Who owns it, on any browser (my call).** Ownership comes from this browser's `TeamLinkRecord`
(`src/state/teamLinks.ts`) where there is one, and otherwise from the signed-in person's My links
(`listMyShares` in `src/io/share.ts`, which the server answers by owner): a link of theirs that matches
the open diagram's source makes it theirs. On a second machine, then, the owner signs in and sees
**Publish**. "Changes not published" compares the open diagram with the latest published version
fetched from the server (the `head` route), not with a copy kept in this browser.

- A **teammate's copy** of a team link, or a reader's copy of a public link, shows **Share** (which makes
  a link of their own from their copy, as today), and the line under the name reads "Copy of version 3"
  (or "· version 4 is newer").
- A person who is **not signed in** sees **Share**, and the line says what this browser knows.

**Share** opens a short sheet that asks one thing: **who is this for?**

```
Share "Orders system"
  ○ Anyone with the link     A copy for whoever has it. Encrypted before it leaves this browser.
                             We cannot read it. It does not follow your changes until you update it.
  ○ My team                  Teammates signed in to your Workspace open it. Each publish is a new
                             version; teammates can watch it. We can read it.
  ○ Everyone                 Anyone can open it, read-only, always the latest you published.
                             We can read it.                                     (section 7)
                                                                    [ Cancel ]  [ Make the link ]
```

- Sign-in appears **inside the choice that needs it** (My team, Everyone), not at the top of the sheet.
  Today's words for a personal account and an unsure Workspace stay.
- After **Make the link**, the sheet shows the link and **Copy link**, and nothing else. Title defaults
  to the diagram's name and can be changed in Link settings.
- **Publish** (for a team or public link the person owns) opens a smaller sheet: the note ("What changed,
  in a line"), what watchers will be told, the conflict warning when someone published first, and
  **Publish**. This is the loop for keeping team and public diagrams current.
- **Link settings** (from the Library row's `⋯`, and a link at the foot of the Publish sheet) holds what
  is set once: title, how long it works, chat channels (webhooks, "Send a test"), and **Stop sharing**.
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
- **No marking of single fields (my call).** A `Finding` does not say which field it is about, and code
  rules could not say it either; marking fields would mean a change to the rule and pack format, which
  this work does not make. The questions at the top of the block, with their fix hints, are enough. (The
  existing `stateOf` in `BlockForm` only marks a field left at its default; it stays as it is.)
- **A block's Properties, in order:**
  1. Header (kind, lock), Name.
  2. Its open questions (new, above).
  3. The pack's sections: the properties the rules read, and Numbers.
  4. Layer (only when the diagram has layers).
  5. Notes.
  6. Collapsible, closed by default unless filled: **About** (owner and links), **Another diagram**
     (Opens, Appears in), **Comments** (shows its count in the heading).
  `FormSection` (`src/panels/fields.tsx`) gains an optional `collapsible` with a remembered open state per
  section title.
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

- Gone from More because they have one home elsewhere: New and Open (the Library's head), Documentation
  (the status bar), Examples (Library, empty canvas), Share (top
  bar), Review stats (review foot), Select everything (keep `Ctrl/Cmd+A`; also in the canvas right-click
  menu).
- The "Advanced" fold goes: four short headings are easier to scan than a fold to open **(my call)**.
- Theme becomes one row that opens its four choices in place, so the menu is short.
- Files: `src/panels/more.ts` (`moreItems`, `MoreAction`), `MoreMenu.tsx`, their tests.

### 7. Public links (new; needs the server)

**(my call — the owner was asked "where should readers of a public diagram find it?" and has not yet
answered; build this last so the answer can still change it.)** The pick is a public Sruja link, not an
embed.

- A third `mode` on the readable share that team links already use (spec 18, `shares/{id}` in
  Firestore): records today have `mode: 'link' | 'team'` with `teamDomain` (`server/src/records.ts`);
  add `'public'`. Same versions, history, watch and channels. The server can read it; the Share sheet
  says so.
- **Reading without a sign-in**: today a GET with no token never looks in Firestore (`mightBeTeam` in
  `server/src/service.ts`). A public record must be found and served without one.
- **Making** one needs sign-in with any Google account (a personal account is enough; no Workspace).
- **Opening** one needs no sign-in. It opens like a team link's copy today (a copy that knows where it
  came from, with the "newer version" bar). **Watch asks the reader to sign in** with any Google account,
  because the watch route keeps a watcher by uid **(my call)**. It starts in the look-first mode phones
  already have, with **Edit a copy** to start changing it **(my call)**.
- **How long it works (my call)**: records keep their required `expiresAt` (it drives Firestore's TTL),
  set to a year from the last publish; each publish, and each visit by the owner, moves it on. In
  practice a public link the owner still keeps up never runs out, and Stop takes it down at once. Each owner may keep a limited
  number of public links — **number left to the builder**. This is a new count per owner; the existing
  `server/src/firestoreLimiter.ts` limits writes per minute from one address and is not that count.
- Server: `server/src/service.ts` (the `/s/:id` routes and their sign-in check), `shareRecords.ts`,
  `records.ts`, `server/firestore.rules` (which denies all client access, and should still) and their
  tests. Client: `src/io/share.ts`, `shareProtocol.ts`,
  `src/state/teamLinks.ts`.
- If the owner later wants embedding, the server can render a picture of the latest public version at a
  stable address. Not part of this work.

### 8. First use

- **The tips bar goes.** In its place, on a first visit only, one small card in the canvas's lower left
  (above the zoom buttons), with the same four tips as short lines, **Start from a blank canvas**, and ×.
  It is dismissed for good as the bar is today (`src/panels/Tips.tsx`, `src/io/tips.ts`). Starting from
  a blank canvas dismisses it (fixes B2).
- **The blocks panel names its blocks at 1440 wide with the review open.** Today `Palette.tsx` makes it a
  rail at 1440 wide or narrower while the review is open. The new rule makes it a rail only below 1280
  with the review open, a new threshold and not a tweak **(my call; the builder checks that the order
  example still fits at "fit view" at 1440×900 and says so in the PR)**. The rail's hover names stay.
- The empty canvas keeps "Load an example", "Describe your system" and the samples, as today.

## Delivery order

Each line is one pull request, in this order. Each updates the README rows and `build-status.md` rows it
moves, and its tests.

1. **Bugs B1–B4**, and the wrong "2.8 comments: Not built" row.
2. **Block and connection Properties**: new order, their questions at the top, collapsible sections.
3. **Right panel tabs**: Review first; Layers into the diagram's Properties; Packs into the diagram's
   Properties, with the two "change packs" links; Packs leaves the top bar; Review stats to the review
   foot.
4. **First use**: tips bar to a card; the blocks panel names at 1440.
5. **More's four headings**, and the duplicates removed.
6. **The Library**: replaces the Diagrams menu; takes My links and Watching; Map loses Recent and Not
   linked. The name button opens it; the breadcrumb only inside another diagram.
7. **The "where it lives" line** under the name, replacing "Saved in this browser" in the status bar.
8. **Share, Publish and Link settings** as three sheets; the button's two names.
9. **Public links**, server then client, after the owner confirms section 7.

1–5 change no behaviour, only where things are. 6–8 move behaviour without changing it. 9 adds a
feature.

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
- Which sections of a block's Properties start open on a block that has filled them.
- The public-link limit per owner.
- Whether "Share a link to here…" is also worth a place in the Library row's `⋯`.

## Open for the owner

1. **Public diagrams**: a public Sruja link (built as section 7), or an always-current picture embedded
   in other sites (README, Confluence), or both. Section 7 waits on this.
2. **The blocks panel at 1440** (section 8): names instead of icons costs the canvas about 150 pixels
   while the review is open. If that is too much, keep the rail and add the names on hover only.
