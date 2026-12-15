# Design: the UX of the navigator and the watcher

Approved by the owner on 15 December 2026, and revised the same day. It settles the five questions
left open by [the brainstorm](2026-12-15-navigator-watcher-ux-brainstorm.md), and reads beside
[spec 19](../../spec/19-navigate-the-whole-system.md) (the navigator, N.1–N.6 built) and
[spec 20](../../spec/20-watching-team-links.md) (the watcher, W.1–W.4 built).

**The revision.** The first version assumed the watcher was not built, as spec 20's header said.
It was: PR #116 (`watching-team-links`) merged W.1–W.4 on 15 December, and only email (W.5) is
missing ([build status](../../build-status.md)). The watcher tracks now review and fix what is
built instead of designing and building it. Track 1 is unchanged.

## Intent

The owner's worry: the navigator and the watcher are big features, and without very good UX they
feel useless. The brainstorm put each feature's risk in a different place:

- **Navigator:** the risk is in how moving feels: ⌘K, the zoom transition, peek and orientation.
  It is built, so the cheapest way to find what is wrong is to watch people use it.
- **Watcher:** the risk is in three moments: publishing, the notice, and coming back to a newer
  version. These are mostly words. They are built, so the work is to hold the built words up to the
  bar and change what falls short, before pilot teams form habits around them.

Success is the bar already gathered in the brainstorm ("The bar for 'very good'"). The two lines
that decide it: four of five first-time testers answer the five wayfinding questions unaided inside
fifteen minutes, and the watcher's summary of one added queue reads as a person would write it.

## Goals

- Find and fix where real people get lost in the navigator, on a real system.
- Bring the built watcher's three moments up to the bar, with the owner signing off on the words.
- Make watcher notices open at the changed block, not at the top of the link.
- Measure the watcher in the same pilot as the navigator.

## Non-goals

- A broad polish pass across navigator surfaces before the test. Fixes follow what testers trip on.
- W.5 (email). It waits until pilot teams ask for it. W.4 (chat channels) is built and stays.
- Reworking the watcher's server or storage beyond what deep links need.
- New features. Everything in this design is testing, reviewing or fixing.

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

**Picked:** test and fix for the navigator, and a review against the bar for the watcher. The
navigator's UX exists, so watching it in use is cheaper than having opinions about it. The watcher's
deciding surfaces are words, which a review can judge before any tester sees them.

For the test system, three options were weighed: map Tanuh's Samvit platform, use the shipped
orders example ("A checkout, all the way down"), or a rough round on the example first.
**Picked: Samvit.** It is the only option testers have not seen, and it has real owners, runbooks
and diagrams of different ages, which three of the five questions depend on. The orders example
ships in the app, and it lacks owners, runbooks and checked dates.

## The decisions, as the owner made them

1. **Order of work:** the navigator first. The watcher review runs alongside. (The original
   decision, to start W.1–W.3 after the first round's fixes, no longer applies: they are built.)
2. **Deep links:** every watcher notice opens at the changed block (`&d=<diagram>&b=<block>`).
3. **⌘K is the first surface to polish**, ahead of the map tab.
4. **The map tab is also the health page:** amber staleness and owner filter chips.
5. **Mockups:** for the watcher's three moments. Since they are built, these are screenshots of
   the real screens with the proposed changes marked, not mockups from scratch.
6. **The Samvit map is private:** a team link, not committed to this repo (which is heading toward
   open source). Testers come from inside Tanuh, outside the Samvit team.
7. **The owner signs off on the watcher's words** before any change to them is made.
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

## Track 2: review the built watcher (alongside track 1)

### 2a. Hold the three moments up to the bar

What is built, and what each moment is checked against:

| Moment | Built as | Checked against |
| --- | --- | --- |
| Publish | **Publish update** in the Share sheet: a note of at most 140 characters and a preview of what the team will be told (`ShareDialog.tsx`, `summarizeChanges` in `src/io/compare.ts`) | One note field, one button, under ten seconds; the preview is exactly what watchers get |
| Notice | The Watching row in My links: a dot and the summary (`WatchingRows` in `MyLinks.tsx`); the chat post: note, first twenty lines of the summary, a count of the rest, and a link (`notifyHooks` and `hookMessage` in `server/src/service.ts`) | Five-second skimmable; ends in **Open where it changed ›**; never the diagram |
| Return | The bar above the status line: "A newer version, N, was published on <day>: <note>", with **Open it beside this one**, **Watch** and **History** (`VersionBar.tsx`) | A quiet bar, not a modal; Watch where people meet it |

The deliverable is one review page: a screenshot of each moment on the orders example with one
queue added, beside the brainstorm's sketch, and a list of proposed word changes. It includes the
summary that example produces, judged by spec 20's test: does it read as a person would write it?
The owner signs off on the list; the agreed changes are then made as code changes, test-first.

### 2b. Deep links to the changed block

Today a notice opens the top of the link: the chat post links to `/#s=<id>`, and a Watching row
opens the link by its id. Deep links into a diagram already work for share links
(`src/io/share.ts`, `src/io/startup.ts`), and `diffDesigns` already works on block ids, so the fix
is small:

- At publish, the app picks the **landing**: the diagram and block a notice opens at, using the
  rules below, and sends it with the summary. The server keeps it on the version, as it keeps the
  summary.
- The chat post's link, the Watching row and the newer-version bar all open at the landing.
- The landing applies to every version a watcher is told of, so each version in History links to
  its own change too.

**The landing rules** (Claude's calls; the review page should show whether they read right):

- When several things changed: the first added block, else the first renamed one, else the first
  block at either end of an added or changed connection, else the diagram with no block selected.
- When several versions are unseen, the Watching row and the bar open at the latest version's
  landing. No diff across versions is computed.
- A link always opens the latest version, as team links do. If the landing's block is not in it,
  the link lands on its diagram with no block selected, and if the diagram is gone too, at the top.
- A teammate who already has a copy gets the newer version opened beside it, as the bar does today.

### 2c. The watcher joins the pilot

Spec 20's measures go on the outside-testing page beside spec 19's test, and run on the Samvit pilot:
team links published more than once, watchers per link beyond the owner, notices opened against
notices sent, and unsubscribes plus channels switched off (more than one in ten means noise). After
two weeks, ask each pilot team spec 20's question: did anyone learn of a change to a system they
depend on from Sruja, before it surprised them?

### 2d. Set the record straight (done with this revision)

- Spec 20's header says "Nothing here is built yet". It becomes a line saying W.1–W.4 were built on
  15 December and W.5 was not, pointing at the build status.
- The brainstorm gains a note at the top that it was written without knowing W was built, and that
  this design supersedes its watcher sections.

## Left to the builder

- How the Samvit map is split into diagrams below the containers level.
- How the landing is stored on a version and carried in the link, within the existing `&d=&b=`
  scheme.
- The exact Samvit wording of the five questions, within the skills table above.
- How fixes are grouped into pull requests.
- The visual detail of the mockups, within the design system's themes and breakpoints.
