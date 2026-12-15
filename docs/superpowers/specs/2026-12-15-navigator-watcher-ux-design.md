# Design: the UX of the navigator and the watcher

Approved by the owner on 15 December 2026. It settles the five questions left open by
[the brainstorm](2026-12-15-navigator-watcher-ux-brainstorm.md), and reads beside
[spec 19](../../spec/19-navigate-the-whole-system.md) (the navigator, N.1–N.6 built) and
[spec 20](../../spec/20-watching-team-links.md) (the watcher, not started).

## Intent

The owner's worry: the navigator and the watcher are big features, and without very good UX they
feel useless. The brainstorm put each feature's risk in a different place:

- **Navigator:** the risk is in how moving feels: ⌘K, the zoom transition, peek and orientation.
  It is built, so the cheapest way to find what is wrong is to watch people use it.
- **Watcher:** the risk is in three moments: publishing, the notice, and coming back to a newer
  version. These are mostly words, and nothing is built yet, so they are cheap to design now and
  expensive to rebuild later.

Success is the bar already gathered in the brainstorm ("The bar for 'very good'"). The two lines
that decide it: four of five first-time testers answer the five wayfinding questions unaided inside
fifteen minutes, and the watcher's summary of one added queue reads as a person would write it.

## Goals

- Find and fix where real people get lost in the navigator, on a real system.
- Design the watcher's three moments in words and mockups before any of W is built.
- Make sure watcher notices open at the changed block from the first build.

## Non-goals

- A broad polish pass across navigator surfaces before the test. Fixes follow what testers trip on.
- W.4 (chat channels) and W.5 (email). They wait until testers ask for them.
- New navigator features. Everything in this design is testing, fixing or designing.

## Anti-goals

- A test that tells us nothing because testers already know the system, or because the questions
  can be answered without navigating.
- Watcher summaries or notices that read like machine output. If they do, the watcher has failed,
  however well it works.
- Navigation chrome that competes with the canvas.

## Approaches considered

| | Test and fix | Polish pass |
| --- | --- | --- |
| What | Run spec 19's outside test and fix exactly where testers trip | Tune each surface against the bar before any test |
| Trade-off | Fixes may chase one system's quirks | Weeks spent on things testers might never have tripped on |

**Picked:** test and fix for the navigator, and design tightly before building for the watcher. The
navigator's UX exists, so watching it in use is cheaper than having opinions about it. The
watcher's UX does not exist yet, and its deciding surfaces are words.

For the test system, three options were weighed: map Tanuh's Samvit platform, use the shipped
orders example ("A checkout, all the way down"), or a rough round on the example first.
**Picked: Samvit.** It is the only option testers have not seen, and it has real owners, runbooks
and diagrams of different ages, which three of the five questions depend on. The orders example
ships in the app, and it lacks owners, runbooks and checked dates.

## The decisions, as the owner made them

1. **Order of work:** the navigator first. The watcher's three moments are designed alongside.
   W.1–W.3 start once the **first** test round's fixes land; any later rounds run alongside the
   watcher build, so recruiting never holds it up. After W.3, stop.
2. **Deep links from day one:** every watcher notice opens at the changed block (`&d=<diagram>&b=<block>`).
3. **⌘K is the first surface to polish**, ahead of the map tab.
4. **The map tab is also the health page:** amber staleness and owner filter chips.
5. **Mockups:** for the watcher's three moments. The navigator's screens exist, so they get tested,
   not mocked up.
6. **The Samvit map is private:** a team link, not committed to this repo (which is heading toward
   open source). Testers come from inside Tanuh, outside the Samvit team.
7. **The owner signs off on the watcher's words and mockups** before any watcher code starts.
8. **People:** the owner reviews the Samvit map draft, recruits the testers and runs the timed
   sessions.

## Track 1: the navigator (now)

### 1a. Map the Samvit platform

- Claude drafts a system of at least three levels (system context → containers → components) from
  Tanuh's repos. Likely sources: `samiksha`, `ocs-highrisk-inference`, `tanuh-data-lake`,
  `tanuh-deidentifier`, `tanuh-odk`, `tanuh-avni-client`, `infra`. `tanuh-samvit` itself is only
  the OCS guide site at samvit.tanuh.ai.
- Each service, job and store gets its About fields (N.5): owner, repository, runbook where one
  exists. Diagrams get "Mark as checked" dates that reflect when someone really checked them, so
  that at least one diagram is stale and the amber has something to show.
- The owner reviews and corrects the draft before any tester sees it.
- The map lives as a private team link, never committed to this repo, and stays as the team's real
  Samvit map afterwards. Any working file used while drafting stays outside the repo.
- Whatever is awkward while drawing it goes on the fix list too, just as the twenty drawings did
  for the review.

### 1b. Rewrite the five questions for Samvit

Spec 19's questions are about checkout, payments and a confirmation email. Each Samvit version must
test the same skill as the original:

| # | Skill | Original |
| --- | --- | --- |
| 1 | Find which store a flow writes to | Which store does checkout write to? |
| 2 | Find a block's owner and runbook | Which team owns payments, and where is its runbook? |
| 3 | Follow a flow across levels; tell sync from async | From tap to confirmation email: which steps do not wait? |
| 4 | Find the stalest diagram | Which diagram has not been checked for the longest? |
| 5 | Go down to a deep block and back to the top using only the screen | Reach the database behind payments, then back |

The Samvit versions replace the orders wording on
[the outside-testing page](../../evaluation/outside-testing.md). Each answer has to be reachable in
the map from 1a; the reviewer checks this when correcting the map.

### 1c. Run the test and fix

- Five testers from inside Tanuh but outside the Samvit team, so that knowing the system cannot
  stand in for navigating it. The owner recruits them and runs the sessions.
- Record the time to each answer and every wrong turn, as spec 19 asks.
- Fix exactly where testers trip. When fixes compete for time, ⌘K comes first.
- Done when four of five testers answer all five, unaided, inside fifteen minutes. If a round
  fails, fix and run a new round with new testers.

### 1d. The map as health page

Amber staleness and the owner filter are built (N.5). Today the owner filter is a dropdown
(`MapPanel.tsx`); the owner chose chips. Change it to a row of chips (All plus one per owner) before
the test, so testers see the intended design.

## Track 2: the watcher's three moments (alongside track 1)

Words and mockups only, in the tool's own visual language. No W code. The owner signs off on them
before track 3 starts.

- **The publish moment:** a sheet with one note field, a preview of what watchers will be told,
  and **Publish**. Under ten seconds.
- **The notice:** title, version, who, the note, the summary, and **Open where it changed ›**, a
  deep link to the changed block. Never the diagram itself. Within W.1–W.3 the notice is the row in
  My links' Watching list (W.3); that row takes this layout. The mockups also show the same notice
  as a chat message, so W.4 inherits the words if it is ever built.
- **The return:** a quiet bar, not a modal, offering **Open it beside this one** and **Watch**.
  As spec 20 says, "beside" opens the newer version as a new diagram next to the teammate's copy.
  Extending the Compare sheet with the structural diff is left for later (Claude's call: it is
  extra work in W.1/W.2 that the test of usefulness does not need).

The deep link applies wherever a version is named: the Watching row, the newer-version bar and the
version list.

The brainstorm's sketches are the starting point. The test of the words is the one spec 20 sets:
the summary for the orders example with one queue added must read as a person would write it.

**A requirement on W.2 that this design adds:** `diffDesigns` must report, for each added, removed
or changed block and connection, its id and the id of its diagram, not only its name. That is what
lets a notice build the `&d=&b=` link. Deep links into a diagram already work for share links
(`src/io/share.ts`, `src/io/startup.ts`), so the rest of the handshake is cheap.

**Which block a notice opens at** (Claude's calls; the mockups should show whether they read
right):

- When several changed: the first added block, else the first changed one, else the diagram of the
  first removed one, with no block selected.
- When several versions are unseen, each version's row links to its own change, and the bar links to
  the latest version's change. No diff across versions is computed.
- A link always opens the latest version, as team links do. If the named block is no longer in it,
  the link lands on its diagram with no block selected, and if the diagram is gone too, at the top.
- A teammate who already has a copy gets the newer version opened beside it, through the same path
  as the bar.

## Track 3: build W.1–W.3 (after the navigator fixes land)

Starts once the first navigator round's fixes land and the owner has signed off track 2. As
spec 20 sets out (pull requests 1–8), with the words and mockups from track 2 and the W.2
requirement above. Then stop. W.4 and W.5 wait until pilot teams ask for them. Spec 20's measures
apply, especially owners publishing more than once and fewer than one in ten unsubscribing.

## Left to the builder

- How the Samvit map is split into diagrams below the containers level.
- The exact Samvit wording of the five questions, within the skills table above.
- How fixes are grouped into pull requests.
- The visual detail of the mockups, within the design system's themes and breakpoints.
