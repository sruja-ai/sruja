# Testing tips

Problems already met while testing Sruja. Read the part you need.

## Repeated Check runs on a pull request

A push to a PR branch normally triggers one Check run through `synchronize`. The separate `push` trigger
only watches `main`. Opening, reopening or editing a PR also starts Check. An edit can change the title
checked by `conventional-title` or the base used to decide which files changed. Even a description edit
can start a run with the same commit. GitHub cancels superseded runs for the same PR.

To avoid extra runs, prepare the title and description before opening the PR and combine later edits.
For repeated runs, compare the event, head SHA and creation time in Actions. On #845, three
`pull_request` runs started for `d968d877` in 26 seconds. The run records alone do not identify
which edits occurred.

## Browser checks

- Start from empty storage and serve a fresh build on its own port, so the test cannot touch your own diagrams.
- Go through the whole action: the normal way in, one mistake, the recovery and a reload.
- Check 320 × 568 and 375 × 667, and a phone in landscape. The toolbar wraps, and sharing adds a button to it. Build with
  `VITE_SHARE_SERVICE=https://example.invalid` to see that button without sending anything.
- A tidy screenshot can hide a button too small to press. Measure it: at least 24 by 24 pixels.
- Playwright scrolls a control into view and focuses it before acting, which hides real faults. Check first that the
  control is inside the window and not covered (`elementsFromPoint`), and check `document.activeElement` before pressing Enter.
- Wait for the canvas to stop moving before measuring. Compare zoom with a tolerance, because browsers round differently.
- The page saves as it closes. Go to an empty page on the same origin before replacing its storage.
- On a Mac run Firefox through `bun run smoke:firefox`, which sets up and removes its temporary profile.

## Optional drawing simulations

Run these only when investigating drawing, layout or review behavior. They are separate from bun run test,
the standard smoke groups and CI. Build the version you want to check first. The runner serves the local
build on loopback and creates a fresh Playwright context for each case. It uses the visible UI and never
seeds a drawing, signs in or shares anything.

```sh
bun run build
# Install missing Playwright engines once, if needed.
bun run playwright install chromium firefox webkit
# One desktop case on one engine
BROWSERS=chromium bun run simulate:drawing checkout
# A few cases on two engines
BROWSERS=firefox,webkit bun run simulate:drawing placement hospital
# All cases on all three engines
bun run simulate:drawing
```

| Case | What to watch |
| --- | --- |
| checkout, agent | Cancel a search, draw the flow and correct stacked retries |
| payments, streaming | Connect services and stores. Payments also checks the nine-call explanation and repair |
| shortener | Add, name and link with keys, undo and redo |
| chat, auth | Fast typing and shorter pointer paths |
| delivery, events | Pan, zoom, resize, edit a nested drawing and group blocks |
| hospital | Edit a reopened drawing and reload again |
| placement | Drop three spaced blocks without rearranging them. Check for viewport jumps and overlap (#1222) |
| phone | Tap to edit and review at 390 × 844. Chromium also sends a touch drag and two-finger pinch |

The command prints its local output folder under `docs/superpowers/drawing/`. Read `results.json`
first. Each engine and case has a WebM recording, PNG milestones, a Playwright trace and a
`session.json` with action timings, pointer positions, findings when captured and errors.
Run `bun run playwright show-trace path/to/trace.zip` to inspect a gesture. A failed check adds
`failure.txt` and the command exits nonzero after the other cases finish. Review the trace before
reporting a defect. A stale locator or missing browser is a test problem.

Keep recordings local and remove old run folders when finished. Script timings include automation and
capture overhead. Use [outside testing](evaluation/outside-testing.md) for human discovery and usefulness.

## Loading and size

- The entry budget is measured on Linux, where the build is slightly larger than on a Mac. Leave some room.
- A smaller entry file does not prove a faster start. Count everything fetched on a first visit.
- When a part loads later, test it slow, failed and offline. Google sign-in must still open directly from the click.

## Command line and MCP

- Test the packed command in a folder outside the repository. Running from source hides packaging faults.

## CI and releases

- For a large change to the canvas or startup, run the browser tests before merging:
  `gh workflow run ci.yml --ref your-branch`, or `bun run smoke:chromium` on your machine after a build.
- After merging, check that **Check** passed on main. It publishes the site, and the browser tests run there.
- Compare a branch with main using three dots (`git diff main...branch`). Two dots makes newer work on main look removed.
- A release PR's checks wait to be started by hand. [Releasing](RELEASING.md) has the steps.
- After a release, check that the tag points at the release commit.
