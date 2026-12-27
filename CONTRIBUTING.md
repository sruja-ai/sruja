# Contributing

Thanks for helping. This page covers what you need to make a change and see it merged.

## Set up

```sh
git clone https://github.com/sruja-ai/sruja.git
cd sruja
npm install
npm run dev        # http://localhost:5173
```

You need Node 26 or newer. You can run the editor in your browser without signing in. The one part that runs on a server is the share service in `server/`, which is put out separately and keeps sealed copies for anonymous links and readable versions for team links. Its tests run in that folder; to run the service itself from here, see [its README](server/README.md).

## Where to start

If you work with coding agents, [give each agent a separate worktree](AGENTS.md#use-one-worktree-per-agent). See [who to ask for a second opinion or review](AGENTS.md#who-to-ask) and check existing assignments before starting another review. In an Orca chat, preview a question with `npm run ask -- 'What test would reproduce this failure?' --dry-run`. See [Ask for advice in Orca](AGENTS.md#ask-for-advice-in-orca) for model selection and follow-ups.

- Pick an open issue, say on it that you are working on it, and open a pull request against `main`. [How we work](CLAUDE.md#how-we-work) has the steps.
- Open the app and choose **Try a review** on the empty canvas. [docs/concepts.md](docs/concepts.md) has the words the app, the CLI and these docs use.
- Read [the code map](docs/development.md#how-the-code-is-arranged), then [what is built and what is not](docs/build-status.md).
- Browse [the open issues](https://github.com/sruja-ai/sruja/issues). Work ready for someone new is labelled `good first issue`; if none is open, a small documentation or test gap is a good start, and it is worth saying on an issue what you plan before a large change.
- Ask a question by opening an issue.
- Everyone taking part is held to the [Code of Conduct](CODE_OF_CONDUCT.md). Report a security problem privately as [the security policy](SECURITY.md) says, never in a public issue.

## Before a change is called done

### Choose local checks by risk

- For prose alone, read the changed text, check links and run `git diff --check` against the base.
- For a bounded code change, add or update a regression test, run the affected tests and lint the changed files. Exercise the changed command or UI flow. For CI edits, lint the workflow and test its triggers and gates.
- For shared contracts, storage, authorization, publishing, broad changes or uncertain impact, run `npm run check` and relevant integration checks. Run `npm run budget` after building when bundle size could change.

Open a PR for CI feedback. PRs run the build, both coverage gates and the Firestore tests. The Chromium browser tests run after the merge, and the site is only published when they pass. PRs that only edit `docs/testing-tips.md`, `CLAUDE.md` or `CONTRIBUTING.md` get lighter checks.

```sh
npm run check      # lint, type-check, tests, the share service type-check, and build
```

To run one test file while working:

```sh
npx vitest run src/packs/core/rules/noTimeout.test.ts
```

The regular suite generates diagrams of 1 to 32 blocks and checks that renaming, moving, saving and deleting blocks preserve the right IDs, connections and Unicode names. Each case prints its seed in the test name. To replay a failure, substitute the reported seed for 17 below.

```sh
npx vitest run src/model/editRoundTrip.test.ts -t 'seed 17$'
```

For visible changes, look at the result in the browser, at a laptop window and at a projector size. The tests cover the model and the rules well and the canvas far less, so a change to what is drawn is not checked until someone has seen it. The browser walks in `scripts/smoke-*.mjs` are for that. They need Playwright's browsers (`npx playwright install`) and are run one at a time, for example `npm run smoke:webkit`; `npm run check` does not run them.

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

## Adding a pack

Blocks, properties and rules all come from packs. A new pack is a new folder under `src/packs/`, with no change to the rest of the code. [docs/packs.md](docs/packs.md) is the guide.

## Pull requests

Keep each pull request to one change, and give it a conventional-commit title that says what that change does (`fix(map): keep the tree open at narrow widths`, `docs(cli): say what exit 1 means`). Say what you saw in the browser. If a change alters what a diagram file can hold, update [docs/diagram-file.md](docs/diagram-file.md); if it alters the core pack, run `npm run schema` so the schema is written again.

## The site

[sruja.ai](https://sruja.ai) is the latest commit on `main`. The workflow that checks pull requests and pushes to `main`, `.github/workflows/ci.yml`, builds the app after a push to `main` and publishes what it checked, if everything passed. There is one site and no staging site, so a change is live a few minutes after it is merged. It is static files served by GitHub Pages from this repository. The only thing that runs on a server is the share service, which is put out from `server/` onto Cloud Run and is told to the build by the `SHARE_SERVICE_URL` variable of the repository.

## Licence

By contributing, you agree that your contributions are licensed under the MIT Licence or the Apache Licence 2.0, the same as the project.

## Commit messages and releases

Give pull requests Conventional Commit titles and use those titles for squash commits. See [Releasing](docs/RELEASING.md) for versioning, release notes, and the release PR process.
