# 19. Navigate the whole system

Proposed on 15 December 2026, for the owner's approval. N.1 through N.6 are built (15 December),
the audit's gaps closed with them: the peek card says who owns the diagram beneath — the About
owners its blocks name — and answers Space and a touch's 500 ms long press as well as a rest of the
pointer; the breadcrumb's last name offers a link, "Share a link to here…" where the diagram is not
shared and "Copy link to here" where it is; the smoke walks Back and Forward in WebKit, Chromium and
Firefox and opens a copied link in a private window; the level move and the peek are timed at 300
blocks on a development build, at the margins the spec sets; the deployed readers are tried on real
public samples, kept with their commits and licences; and the outside testers' material ships as the
payments-platform example.

From the owner, 15 December 2026: "Figma helps you navigate every page of a web or mobile app.
Sruja should help you navigate the entire software architecture of a system, end to end."

## Why

Figma is valued less for drawing screens than for letting anyone find their way around a whole
product: a list of every page and frame, zoom from the whole canvas into one screen, prototype links
that walk a user journey, components that change everywhere at once, and a click that shows the
spec. An architecture has the same need and no good answer. A new engineer asks "where does
checkout write?", "who owns this?", "what happens after the queue?", and today the answer is spread
over stale slides, wiki pages and people's heads.

Sruja already has most of the parts. What it lacks is the thing that turns separate diagrams into
**one system you can move around in**, and that keeps that system telling the truth.

| In Figma | In Sruja, after this spec |
| --- | --- |
| Pages panel, layer list | The system map: a tree of every diagram and level (N.2) |
| Zoom from canvas into a frame | Go down from system context to containers to components, and back (built; N.2 makes it visible, N.2b makes it smooth) |
| Back, forward, a link to one frame | The browser's Back goes up a level; a link opens one diagram at one block (N.2b) |
| Hover a frame to preview it | Peek at what is beneath a block without leaving (N.2b) |
| Components: change once, everywhere follows | A stand-in follows the block it stands for (N.1) |
| Find across the file | Search every diagram of the system, and "where it appears" (N.3) |
| Prototype flow across screens | One request traced end to end, across levels (N.4) |
| Dev mode: click to see the spec | Owner, repository, runbook, dashboard and API links on a block (N.5) |
| Design file is the source of truth | Checked against what is really deployed (N.6) |

The design review stays. Other tools draw zoomable architecture maps (IcePanel, Structurizr);
none of them asks what breaks. The position is: **a map of your whole system that also reviews
itself.**

## What there is now

- **Levels.** A diagram can say its C4 level: system context, containers, components
  (`src/model/levels.ts`, [12](12-more-diagrams.md)). A diagram begun for a block is given the level
  below.
- **Going down and back.** A block or a group opens another diagram with `"opens": "<diagram id>"`.
  The header shows the way back, kept across a reload as the trail in `src/state/diagrams.ts`
  ([07](07-linked-diagrams.md), [decisions](../decisions.md#another-diagram)). `Shift+O` goes down;
  no key goes up. The view cuts from one diagram to the next with no transition.
- **The browser's history is not used.** Nothing in `src` calls `history.pushState` or listens for
  `popstate`, so the browser's Back button leaves the app instead of going up a level. The address
  only ever carries a link that was followed (`?example=`, a share's `#s=…&k=…`), and
  `followPageLinks` in `src/App.tsx` takes it out once it has opened, so a reload opens no second copy.
- **No link to one diagram or one block.** A link opens an example or a whole share, at its top.
- **What lies beneath is easy to miss.** A block that opens a diagram has a small marker in its
  corner, and nothing says how deep it goes or what is there until it is opened.
- **Moving an area out.** "Move to a new diagram…" leaves one group that opens the new diagram, and
  gives each outside block a stand-in there.
- **Stand-ins are copies.** A stand-in is a block with `"standIn": true` and nothing else to say
  which block it stands for (`src/model/types.ts`). Rename "Orders API" in the parent and its
  stand-in below keeps the old name. Across many diagrams, the views drift apart.
- **Scenarios.** A step with `"into": true` goes into the diagram a lit block opens, for that one
  step, and comes back on the next. A talk goes one level deep, not more.
- **Sequence view.** A scenario can be shown as lifelines.
- **Comments** are pinned to blocks and connections ([15](15-comments.md)).
- **Compare designs** says what a change settles, keeps and adds.
- **One file, one link.** A file or a share carries the diagram and every diagram its blocks open.
- **The diagrams list is flat.** It lists every diagram kept in this browser, with no tree and no
  sense of which diagrams make up one system.

## The idea

A **system** is the diagram at the top, plus every diagram its blocks open, all the way down. This
needs no new storage: it is read from the `opens` links that already exist. The diagram no other
diagram opens is the system's top.

Every step below makes that system easier to move around in, or more trustworthy. They are ordered
so each one is useful by itself and none needs a rewrite of how diagrams are kept.

## Before this: trust

The review's credibility comes first, because a map that guesses wrong is worse than no map.
From the plan already given to the coding agent:

1. Done on 15 December 2026 (pull request #102): "Describe your system" guesses a kind from the word
   a name ends on, knows every core kind, and calls a thing outside only when its name says so
   (`src/model/fromOutline.ts`).
2. Done on 15 December 2026 (pull request #103): the person sees each guessed kind before the drawing
   is made, and names the new diagram (`src/panels/DescribeSheet.tsx`).
3. Done on 15 December 2026 (pull request #104): the row of sample diagrams is on the empty canvas
   from the first paint, so the buttons above it no longer jump (`src/canvas/Canvas.tsx`).

Nothing from this list now stands before N.1.

## N.1 A stand-in follows the block it stands for

**What.** A stand-in records which block it stands for, in which diagram. Its name and type follow
that block. Its place, size and connections stay its own.

**File.** `"standIn": true` stays readable. A new form says where the original is:

```json
{ "id": "svc1", "type": "service", "name": "Orders API", "standIn": { "diagram": "d_top", "block": "api" } }
```

A diagram opened from a parent looks up the parent's block and takes its name and type. When the
original is gone, the stand-in keeps its last name and shows a hollow marker, as a missing `opens`
does today. A file of several diagrams re-points `standIn.diagram` with the new ids, as it already
does for `opens`.

**Upgrade.** An old `"standIn": true` block is matched to the parent's block with the same name, once,
when its diagram is opened; it is left as it is when there is no single match.

**Where it is made.** "Start a new diagram for this block" and "Move to a new diagram" write the new
form from now on.

**Done when.** Renaming a block in the parent renames its stand-ins in every child diagram, after a
reload, after a download and upload, and after opening a share. Tests cover the upgrade and a missing
original. The rules still ask nothing about a stand-in.

## N.2 The system map

**What.** A **Map** tab in the left panel, beside the blocks. It shows the system as a tree:

```
Orders platform            System context
├─ Orders platform         Containers
│  ├─ Orders API           Components
│  └─ Payments service     Components
└─ Data lake               Containers
```

- Each row is a diagram, with its level and its count of open questions.
- Clicking a row opens that diagram; the breadcrumb follows, as if the person had gone down
  through the markers.
- The diagram on screen is marked. Rows fold and unfold.
- A diagram that two parents open appears under both, marked as the same diagram.
- Diagrams kept in this browser that belong to no system are listed after the tree, under "Not
  linked".

**Also.** The diagrams list at the top groups diagrams by system, with the top one first.
Choosing another system there lands on that system's overview — its home tab — rather than on a
drawing: the person is in a new system, and the overview is where a system is arrived at. Back
returns to the diagram left behind, with the tab, selection and journey step it was left at.

**Done when.** The tree is read from `opens` alone, with no new storage. Loops (A opens B opens A)
are shown once and do not hang. A system of 50 diagrams draws its map in under 100 ms. Tested at
1440×900 and 1024×768, in the light, dark and projector themes. Usable from the keyboard: arrows
move, Enter opens, left and right fold.

## N.2b Moving and finding

The map says what there is. This step makes moving between levels feel like one place, not a
series of page loads, and makes what lies beneath a block obvious before anyone opens it. Build it
with N.2 or straight after; N.3 and N.4 assume it.

### Moving

**Back and forward.** Every move to another diagram (a marker, `Shift+O`, a breadcrumb, a row in the
map, a search result) adds an entry to the browser's history with `history.pushState`. Its state
holds the diagram's id, the trail and the view. The browser's Back and Forward, the mouse's back
button and the trackpad's swipe then go up and down the way the person came, landing on the block
they went through, at the view they left. The address does not change for these moves, so a reload
behaves as it does today and `followPageLinks` is untouched. An entry whose diagram has since been
deleted is skipped, with a message.

**Keys.**

| Key | Does |
| --- | --- |
| `Shift+O` | Go into the selected block's diagram (as today) |
| `Shift+U` | Go up one level, to the block this diagram was opened from |
| `Alt+←` / `Alt+→` | Back and forward through the diagrams visited, as the browser's buttons do |
| `Ctrl/Cmd+K` | Search the system (N.3) |
| `Shift+M` | Show or hide the map (N.2) |

Each is listed in the keyboard sheet (`?`), and none is read while typing or while a sheet is open,
as with every key today. A letter on its own stays a search for a block. Today Shift with any letter
that is not a tool (`TOOL_KEYS` in `src/canvas/toolKeys.ts`: V, H, L, B) starts a quick add seeded
with the capital, so a block named "Users" can be typed straight onto the canvas. `Shift+U` and
`Shift+M` must therefore go through the same held-key test the tools use (`keyWhileHeld`,
`TYPING_GAP`): a second letter within the gap means a word is being typed and opens the quick add
as before; a single press means the move. `editsTheDiagram` in `src/canvas/keyboard.ts` treats them as
ways, not changes, as it already does `Shift+O`.

**A transition that keeps people oriented.** Going down zooms the view into the block for about
200 ms, then shows the diagram beneath growing out of where the block was. Going up does the
reverse and lands with the block selected. Under `prefers-reduced-motion` it is a cross-fade of
under 150 ms. A move is never slower than 300 ms in all, and input is not blocked while it plays: a
second move cuts the first short. Use the camera the canvas already has; no new dependency.

**Where you were.** The diagrams list and the map start with **Recent**: the last five diagrams
visited in this system, newest first. The view of each diagram is kept, as it is today.

### Finding

**What is beneath, at a glance.** A block that opens a diagram shows, on its marker, how many
levels lie below it ("2 levels") and its count of open questions there. In a group, the count sits in
the group's header.

**Peek.** Resting the pointer on the marker for 400 ms, or pressing `Space` with the block
selected, shows a card with a small picture of the diagram beneath, its name, level, block count,
open questions and owner (N.5). The picture is drawn from the saved model, not a new screenshot,
and is cached until that diagram changes. Clicking the picture goes in; moving away or `Esc` closes
it. On a touch screen a long press shows it.

**You are here.** The map marks the diagram on screen and keeps it scrolled into view. The
breadcrumb shows each level's C4 label in small type under its name, so "Orders API · Components"
says both where and how deep.

**What is not yet seen.** In the map, diagrams of this system not opened in this browser are shown
in lighter type, until opened. Nothing is sent anywhere; it is kept with the preferences.

**A way in for a newcomer.** When a system is opened from a link for the first time, and its top
diagram has a scenario, a small bar offers **Take the tour**: it plays the first scenario, going down
the levels where its steps do (N.4). Without a scenario, the tour steps through the map's tree, top
to bottom, one diagram at a time, with each diagram's name and level as the caption. The bar is put
away for good with its ×.

### Links to one place

**Copy a link to here.** In a block's right-click menu, and under the breadcrumb's last name: **Copy
link to here**. The link opens the system, at that diagram, with that block selected and in view.

- Inside a share, it is the share's link with `&d=<diagram>&b=<block>` added after its key in the
  `#`, so it still goes to no server. `d` names the diagram by its id **in the shared file**, since
  ids are given anew when a file opens; the app maps it to the new id after opening.
- A diagram kept only in this browser has no link anyone else can open. The item then reads **Share
  a link to here…** and opens the Share sheet; once a link exists, the link to here is built from it.
- A link to an example takes `&d=` and `&b=` too, after `?example=`.
- A `d` or `b` that is not in the file opens the top of the system with a short message, never an
  error.

### Done when

- From the top of a three-level system, going down twice with markers and pressing the browser's
  Back twice lands on the top diagram, with the first block selected and the original view. Forward
  goes down again. Tested in Chrome, Firefox and WebKit (`npm run smoke:webkit`).
- A reload after moving keeps today's behaviour exactly; an `?example=` link still leaves the address
  after it opens.
- The move between levels takes under 300 ms on a development build at 300 blocks, and is a
  cross-fade with reduced motion on.
- A peek card appears within 400 ms of resting on the marker, and its picture matches the diagram.
- A copied link to here, opened in a private window, lands on that block at that level; with a
  wrong `b` it lands on the top with a message.
- Every move, the peek and the tour work from the keyboard alone, and each new control has a name
  for screen readers.

## N.3 Search the whole system

**What.** The search box, or `Ctrl/Cmd+K`, finds blocks by name across every diagram of the system
on screen, not only this one. Each result names its diagram and level. Choosing one opens that
diagram, selects the block and brings it into view.

**Where it appears.** A block's inspector lists every diagram where it appears: the original and
every stand-in that follows it (N.1). Each is a link.

**Done when.** Searching "orders" in the order example with two levels finds the block at both
levels, and choosing the lower one opens it with the block selected. Results come in under 50 ms for
1,000 blocks across 50 diagrams.

## N.4 Trace a request end to end

**What.** A scenario can go down more than one level and come back up, so one scenario follows a
request from the user, through the gateway, into the inside of a service, to its database, out to a
queue and on to a worker.

- A step with `"into": true` may now be followed by steps that belong to the diagram it went into,
  until a step marked `"out": true` comes back. Inside, another step may go `into` again, to a depth
  of three.
- While recording, clicking a block's marker goes into its diagram, and the steps recorded there
  belong to it. A **Back up** button in the Flows tab ends the visit.
- While presenting, the breadcrumb shows where in the system the talk is.
- The sequence view lays out every block the scenario touches at every level, with a band over the
  lifelines of each diagram.

**File.** A step carries `"diagram": "<id>"` when it belongs to a diagram other than the scenario's
own. A file of several diagrams re-points it with the new ids. A step whose diagram is missing keeps
its words, loses its marks, and the talk skips over it with a warning, as a missing connection does
today.

**Done when.** The order example carries a scenario "A checkout, all the way down" that goes into
Orders API's parts and back out to the queue, plays and presents without a jump in the view, and
shows as one sequence. Tests cover depth three, a missing diagram and the re-pointing on upload.

## N.5 What a block says about itself

**What.** Under **About** in the inspector, any block can say:

| Field | Example |
| --- | --- |
| Owner | "Payments team" (free text) |
| Repository | A link |
| Docs | A link |
| API | A link to an OpenAPI or protobuf file |
| Dashboard | A link |
| Runbook | A link |

Links open in a new tab. Fields are empty until given, and nothing is stored while they are. The
hover card on a block shows the owner and the links as icons. The map (N.2) can filter by owner.

**A diagram says when it was last checked.** Under the diagram's name: "Checked by Asha, 3 Dec".
**Mark as checked** sets it to the person and the day; anyone can do it; it goes in the file. The map
shows diagrams not checked for 90 days in amber.

**Rules.** One new gentle question, off by default and turned on in the Packs menu: "Who owns this
service?", asked of a service, job or store with no owner.

**Done when.** The fields are in the schema (`npm run schema`), the file-format page says them, an
exported picture leaves them out, and none is sent anywhere.

## N.6 Check the map against what is deployed

**What.** Under More, **Compare with what is deployed…** takes a file the person chooses and shows,
with the existing Compare designs sheet, what the deployed system has that the diagram lacks, and the
other way round. Nothing is changed until the person accepts a difference, one at a time or all at
once, in one step that can be undone.

**First readers, in this order** (each its own pull request, all read in the browser):

1. `docker-compose.yml`: services, images known as stores or caches, `depends_on` as connections.
2. Kubernetes manifests: Deployments and StatefulSets as services and stores, Services and Ingress
   as doors, replicas as instances.
3. Terraform plan or state JSON (`terraform show -json`): the cloud resources the AWS, Azure and GCP
   packs already name.

Matching is by name, then by kind; what cannot be matched is listed as new, never guessed into a
rename. This is also the way to **start** a diagram of an existing system, beside "Describe your
system".

**Done when.** Each reader has tests against real public sample files, a file of 500 resources is
read in under 2 seconds, and nothing is uploaded.

## Later, not in this proposal

- **One catalog under every view.** A system keeps each block once, and every diagram shows a choice
  of them. N.1 gives most of what this would, at a fraction of the cost; revisit only if stand-ins
  that follow are not enough in practice.
- **Zooming through a block by the scroll wheel alone.** Zooming in past a set scale on a block that
  opens a diagram carries on into it, as a continuous zoom. N.2b gives the transition on a deliberate
  move; wait to see whether people also want it on the wheel, where it can surprise.
- **Staying in step automatically.** A check in a pull request that fails when the deployed system
  and the diagram differ. Needs N.6 first, and a decision on running anything outside the browser.
- **Reading traces** (OpenTelemetry service graphs) to draw or check connections.

## What the owner decides

1. **Approve the order** N.1 → N.2 → N.2b → N.3 → N.6, or move one. N.1 is first because the map and search are only as
   good as stand-ins that agree with the original.
2. **Stand-ins:** name and type follow the original; place, size and connections do not. Agree?
3. **Depth:** a scenario goes three levels deep at most. Agree?
4. **N.5 rule:** the ownership question is off by default. Agree, or on in core?
5. **N.2b's keys and tour.** `Shift+U` for up and `Shift+M` for the map, with the held-key test;
   and the tour offered once, on a system first opened from a link. Agree, or other letters?
6. **N.6 and the non-goals.** The spec index lists "no backend". All three readers run in the
   browser and keep to it. Approve N.6 on that basis, and decide later whether the pull-request check
   under "Later" is worth a step outside the browser.

## Pull requests, one change each

| # | Change |
| --- | --- |
| 1 | N.1: `standIn` records its original; name and type follow; missing original shown — built 15 December |
| 2 | N.1: old `standIn: true` upgraded by name; the two ways of making a stand-in write the new form — built 15 December |
| 3 | N.2: the system tree read from `opens`, with tests for loops and shared diagrams — built 15 December |
| 4 | N.2: the Map tab, keyboard and themes — built 15 December |
| 5 | N.2: the diagrams list grouped by system — built 15 December |
| 6 | N.2b: every move between diagrams in the browser's history; Back, Forward, `Alt+←/→` — built 15 December |
| 7 | N.2b: `Shift+U` up and `Shift+M` map, through the held-key test — built 15 December |
| 8 | N.2b: the zoom transition between levels, and its reduced-motion cross-fade — built 15 December |
| 9 | N.2b: the "levels below" count on markers, and the peek card — built 15 December |
| 10 | N.2b: Recent and "you are here" (C4 under the crumb), diagrams not yet seen — built 15 December |
| 11 | N.2b: Copy link to here and `&d=`/`&b=` on shares and example links — built 15 December |
| 12 | N.2b: Take the tour — built 15 December |
| 13 | N.3: search across the system, `Ctrl/Cmd+K` — built 15 December |
| 14 | N.3: "Appears in" in the inspector — built 15 December |
| 15 | N.4: steps that belong to another diagram, `into` to depth three, `out` — built 15 December |
| 16 | N.4: recording and presenting across levels; the order example's checkout scenario — built 15 December |
| 17 | N.4: the sequence view across levels — built 15 December |
| 18 | N.5: About fields, schema and hover card — built 15 December |
| 19 | N.5: "Mark as checked" and the map's amber — built 15 December |
| 20 | N.5: the ownership question — built 15 December |
| 21–23 | N.6: docker-compose, Kubernetes, Terraform readers, one each — built 15 December |

Each pull request runs `npm run check`, updates the README's "Use it" table, adds a dated row to
[build-status.md](../build-status.md), and says why in [decisions.md](../decisions.md).

## How we know it works

The question that matters is not "can it draw?" but **"can someone who did not draw it find their
way around?"** Add these tasks to [the outside-testing page](../evaluation/outside-testing.md), on a
system of at least three levels the tester has never seen, 15 minutes in all:

1. Which store does checkout write to?
2. Who owns the payment service, and where is its runbook?
3. Follow an order from the user's tap to the confirmation email. Which steps do not wait for an
   answer?
4. Which diagram has not been checked for the longest?
5. Starting from the top, reach the database behind payments, then come back to the top, using only
   what is on screen.

Done when four of five testers answer all five, unaided, inside the time. Record the time to each
answer and every wrong turn.

Inside the team, the first real system mapped should be Tanuh's own platform, all the way down.
What it cannot say, or where finding the way is hard, is the next list of fixes, as the twenty
drawings were for the review.
