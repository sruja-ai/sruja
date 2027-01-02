# Contributing

Start with an [open good first issue](https://github.com/sruja-ai/sruja/issues?q=is%3Aissue%20is%3Aopen%20label%3A%22good%20first%20issue%22).
Check the comments and linked pull requests, then leave a comment saying what you plan to do.
You can also pick another [open issue](https://github.com/sruja-ai/sruja/issues) or ask a question there.

## Set up

For a first contribution, [fork Sruja](https://github.com/sruja-ai/sruja/fork) and replace
`YOUR-USERNAME` with your GitHub username. Start your branch from the latest upstream commit.

```sh
git clone https://github.com/YOUR-USERNAME/sruja.git
cd sruja
git remote add upstream https://github.com/sruja-ai/sruja.git
git fetch upstream main
git switch -c my-change upstream/main --no-track
```

For a docs-only change, skip the app setup and [check your changes](#choose-local-checks-by-risk).
Use [Bun](https://bun.sh/) at the version in `.bun-version` for installs, builds, the source CLI and the share service.
Keep Node 26 or newer for the heap-limited card renderer, V8 coverage, Node-specific tools and the published CLI checks.
Use `bun run test` to run Vitest. The command `bun test` selects Bun's own test runner.

```sh
bun install --frozen-lockfile
bun install --cwd server --frozen-lockfile  # needed for the full check
bun run dev        # http://localhost:5173
```

Run these commands from the repository root. Each starts a local process that stops with Ctrl+C.

| Command | What it starts |
| --- | --- |
| `bun run dev` | The editor with Vite hot reload at http://localhost:5173. |
| `bun run dev:discussion` | An editor with two test users and an in-memory share service. Open the two links printed in the terminal in separate browser profiles. |
| `bun run dev:share` | The share service with Bun watch mode. Set the [service environment variables](server/README.md#run-it-from-here) first. |

To use the local share service, start the editor in another terminal with `VITE_SHARE_SERVICE=http://localhost:8080 bun run dev`.

### Check staged changes before committing

Run `bun run precommit` from the repository root. To run it automatically, first check
`git config --get core.hooksPath` and your existing Git hooks. If you already use a
hook, call `bun scripts/pre-commit.mjs` from it. Otherwise enable the checked-in hook with
`git config --local core.hooksPath .githooks`. Use `--worktree` instead of `--local` to
limit this to one checkout when `extensions.worktreeConfig` is enabled.

The hook checks staged whitespace, including Markdown. For code it checks the 400-line
rule and lint in a temporary copy of the index. Changes in `src/` also run the source and wording tests. Editor changes also build the default
and team variants, check chunk sizes and measure the cold editor in Chromium.
Install it once with `bun run playwright install chromium` or set `BUDGET_BROWSER=chrome`
for installed Chrome. Fetch `origin/main` for growth checks or set `SRUJA_BASE=upstream/main`
on a fork. Without a merge base, absolute limits still apply. Both builds use your
installed dependencies and exported environment variables. CI can differ with its
deployment settings and platform. Keep running the risk-based checks below.

## Where to start

If you work with coding agents, [give each agent a separate worktree](AGENTS.md#use-one-worktree-per-agent). See [who to ask for a second opinion or review](AGENTS.md#who-to-ask) and check existing assignments before starting another review.

- To assign an issue to a specific GLM model, see [OpenCode in native Orca Chat](docs/opencode-in-orca.md).
- To [ask for advice in Orca](AGENTS.md#ask-for-advice-in-orca), preview a question with `bun run ask 'What test would reproduce this failure?' --dry-run`.

- Open the app and choose **Orders example** on the empty canvas. [docs/concepts.md](docs/concepts.md) has the words the app, the CLI and these docs use.
- Read [the code map](docs/development.md#how-the-code-is-arranged), then [what is built and what is not](docs/build-status.md).
- Everyone taking part is held to the [Code of Conduct](CODE_OF_CONDUCT.md). Report a security problem privately as [the security policy](SECURITY.md) says, never in a public issue.

## Before a change is called done

Major new functionality and bug fixes must include automated tests (unit, property-based, or integration tests) covering the new or corrected behavior. Prose-only changes do not require tests.

### Choose local checks by risk

- For prose alone, read the changed text, check links and run `git diff --check` against the base.
- For a bounded code change, add or update a regression test, run the affected tests and lint the changed files. Exercise the changed command or UI flow. For CI edits, lint the workflow and test its triggers and gates.
- For shared contracts, storage, authorization, publishing, broad changes or uncertain impact, run `bun run check` and relevant integration checks. Run `bun run budget` and `bun run budget:editor` after building when bundle size could change.

Open a PR for CI feedback. PRs run the build, both coverage gates and the Firestore tests. The Chromium browser tests run after the merge, and the site is only published when they pass. PRs that only edit `docs/testing-tips.md`, `CLAUDE.md` or `CONTRIBUTING.md` get lighter checks.

Once the PR passes its checks and review threads are resolved, choose **Merge when ready** to join the merge queue. GitHub tests the proposed squash on the latest main together with earlier queued changes. The queue runs the full build, coverage gates and Firestore tests even for guidance changes. When the exact commit lands on main, CI reuses the successful queue tests and coverage, rebuilds the site and runs the browser tests. A missing or unsuccessful queue lookup falls back to full checks. Let the queue handle updates to main. If GitHub removes the PR, inspect the failing check or conflict before queuing it again.

```sh
bun run check      # lint, type-check (app, share service and CLI), tests, and build
```

Here’s how to run a single test file and lint it with Oxlint. Replace the example paths with your test and the files you changed.

```sh
bun run test src/packs/core/rules/noTimeout.test.ts
bun run lint src/packs/core/rules/noTimeout.test.ts
```

When two or more local Orca agents are working, each Vitest run in the app or share service uses at most two workers. On smaller machines, each run gets one worker if there are fewer than two CPUs per agent. Vitest checks once at startup. Solo runs, CI and shells outside Orca keep their usual defaults. To override the limit for one run, use `bun run test --maxWorkers=1` or set `VITEST_MAX_WORKERS`.

The regular suite generates diagrams of 1 to 32 blocks and checks that renaming, moving, saving and deleting blocks preserve the right IDs, connections and Unicode names. Each case prints its seed in the test name. To replay a failure, substitute the reported seed for 17 below.

```sh
bun run test src/model/editRoundTrip.test.ts -t 'seed 17$'
```

For visible changes, look at the result in the browser, at a laptop window and at a projector size. The tests cover the model and the rules well and the canvas far less, so a change to what is drawn is not checked until someone has seen it. The browser walks in `scripts/smoke-*.mjs` are for that. They need Playwright's browsers (`bun run playwright install`) and are run one at a time, for example `bun run smoke:webkit`; `bun run check` does not run them.

A few things every change is held to:

- **One undo step per change.** Every lasting change goes through one `commit` in `src/state/store.ts`.
- **No verdict words.** Nothing on screen or in an export may call a design compliant, or say it passes or fails. A test reads the sources for these words.
- **The look comes from the tokens.** Every colour, space, weight, line spacing and size in a style sheet is a token from `src/styles/tokens.css`, and a test fails on one written by hand. [docs/design-system.md](docs/design-system.md) says what goes where, and where to write down a reason for a number.
- **A new dependency earns its place.** Say in the [developer notes](docs/development.md#packages) why it is there.

A change to what is on screen also answers these five, in its pull request:

1. **One place.** Is there exactly one place to find this, plus its key and `Ctrl/Cmd+K`? A second copy in another menu is not added.
2. **Status in sight.** Can a person tell what happened, and where the diagram now lives, without opening anything?
3. **Seen, not remembered.** Is the option shown where it is needed, rather than known only by its key?
4. **Reachable by everyone.** Is every target at least 24 by 24 pixels, can it be done from the keyboard without dragging, and is what has focus never covered?
5. **A way back.** Can it be undone in one step, or left with Escape?

[The design of 15 December](docs/superpowers/specs/2026-12-15-clean-ui-ux-design.md#guidelines-this-design-follows) says where these come from.

## Where things are

[The developer notes](docs/development.md#how-the-code-is-arranged) describe the layout. In short: `src/model`, `src/rules` and `src/packs` are plain TypeScript with no React in them, `src/state` holds the stores, `src/canvas` and `src/panels` are the interface, `src/io` is what is kept and sent, and `server` is the share service. The choices behind the code are in [docs/decisions.md](docs/decisions.md), and what is not built yet is in [docs/build-status.md](docs/build-status.md).

### Maintainer scripts

These write or check files a visitor never needs. The [README](README.md#run-it) keeps the commands a first-time visitor needs.

| Command | What it does |
| --- | --- |
| `bun run schema` | Write `src/model/schema.json` again after a change to the core pack. |
| `bun run icons` | Write `public/favicon.ico` and the phone's icon again, from the two drawings of the mark in `public/`: `favicon.svg`, and `favicon-16.svg` for 16 pixels. |
| `bun run budget:editor` | Open a fresh editor in Chromium and cap first-party JS and CSS through idle at `maxEditorGzipBytes` in `scripts/bundle-budget.json`. Run after building. Use `BUDGET_BROWSER=chrome` for installed Chrome. Keep the blank editor below 500,000 gzip bytes. Only Export, Custom blocks and Import preload among the optional sheets. Workspace directory, My links, optional packs, Compare designs, System Overview and the example file index stay unloaded. Opening the Library keeps optional packs unloaded. A fresh signed-out Library also defers Firebase, Workspace, links and waiting lists until sign-in. Expanding Examples loads the catalog, and choosing a pack example loads the packs. |
| `bun run budget` | Check raw and gzip limits for entry and shared in `scripts/bundle-budget.json`. Lazy elkjs only warns. PRs also limit gzip growth per startup chunk against the base built with the same settings. PRs and pushes to main run both budget checks on the site build and again with team features enabled. |

## Adding a pack

Blocks, properties and rules all come from packs. A new pack is a new folder under `src/packs/`, with no change to the rest of the code. [docs/packs.md](docs/packs.md) is the guide.

## Pull requests

After committing your change, run `git push -u origin HEAD` to push the branch to your fork.
Open a pull request from that branch to `sruja-ai/sruja` on `main`. Keep it to one change.

- Use a Conventional Commit title such as `fix(map): keep the tree open at narrow widths` or `docs(cli): say what exit 1 means`.
- Link the issue, describe the change and list the checks you ran or could not run. For a UI change, say what you saw in the browser.
- If you changed what a diagram file can hold, update [docs/diagram-file.md](docs/diagram-file.md). If you changed the core pack, run `bun run schema` to regenerate the schema.
- Reviews check correctness, regressions in access control, saved data, or deletion, test coverage of the changed behavior, adherence to repo rules, and green CI checks.

See [GOVERNANCE.md](GOVERNANCE.md) for roles and how decisions are made.

If GitHub says your branch is behind, update it before merging. In the fork setup above,
run these commands from your change branch with a clean working tree.

```sh
git fetch upstream main
git merge upstream/main
```

Resolve any conflicts and finish the merge, then repeat the relevant local checks and run
`git push`. Wait for CI to pass and resolve review conversations before merging.

See [How we work](CLAUDE.md#how-we-work) for the merge process.

## The site

[sruja.ai](https://sruja.ai) is the latest commit on `main`. The workflow that checks pull requests and pushes to `main`, `.github/workflows/ci.yml`, builds the app after a push to `main` and publishes what it checked, if everything passed. There is one site and no staging site, so a change is live a few minutes after it is merged. It is static files served by GitHub Pages from this repository. The only thing that runs on a server is the share service, which is put out from `server/` onto Cloud Run and is told to the build by the `SHARE_SERVICE_URL` variable of the repository.

## Licence

By contributing, you agree that your contributions are licensed under the MIT Licence or the Apache Licence 2.0, the same as the project.

## Commit messages and releases

Give pull requests Conventional Commit titles and use those titles for squash commits. See [Releasing](docs/RELEASING.md) for versioning, release notes, and the release PR process.
