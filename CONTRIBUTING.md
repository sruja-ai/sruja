# Contributing

Thanks for helping. This page covers what you need to make a change and see it merged.

## Set up

```sh
git clone https://github.com/sruja-ai/sruja.git
cd sruja
npm install
npm run dev        # http://localhost:5173
```

You need Node 24 or newer. There is no sign-in, and the app runs in the browser. The one part that runs on a server is the share service in `server/`, which is put out separately and keeps sealed bytes and nothing else. Its tests run in that folder; to run the service itself from here, see [its README](server/README.md).

## Before a change is called done

Run the whole check. It is what CI runs on every push and pull request:

```sh
npm run check      # lint, type-check, tests, the share service type-check, and build
```

Then look at the result in the browser, at a laptop window and at a projector size. The tests cover the model and the rules well and the canvas far less, so a change to what is drawn is not checked until someone has seen it.

A few things every change is held to:

- **One undo step per change.** Every lasting change goes through one `commit` in `src/state/store.ts`.
- **No verdict words.** Nothing on screen or in an export may call a design compliant, or say it passes or fails. A test reads the sources for these words.
- **The look comes from the tokens.** Every colour, space, weight, line spacing and size in a style sheet is a token from `src/styles/tokens.css`, and a test fails on one written by hand. [docs/design-system.md](docs/design-system.md) says what goes where, and where to write down a reason for a number.
- **A new dependency earns its place.** Say in the README why it is there.

A change to what is on screen also answers these five, in its pull request:

1. **One place.** Is there exactly one place to find this, plus its key and `Ctrl/Cmd+K`? A second copy in another menu is not added.
2. **Status in sight.** Can a person tell what happened, and where the diagram now lives, without opening anything?
3. **Seen, not remembered.** Is the option shown where it is needed, rather than known only by its key?
4. **Reachable by everyone.** Is every target at least 24 by 24 pixels, can it be done from the keyboard without dragging, and is what has focus never covered?
5. **A way back.** Can it be undone in one step, or left with Escape?

[The design of 15 December](docs/superpowers/specs/2026-12-15-clean-ui-ux-design.md#guidelines-this-design-follows) says where these come from.

## Where things are

[The README](README.md#how-the-code-is-arranged) describes the layout. In short: `src/model`, `src/rules` and `src/packs` are plain TypeScript with no React in them, `src/state` holds the stores, `src/canvas` and `src/panels` are the interface, `src/io` is what is kept and sent, and `server` is the share service. The choices behind the code are in [docs/decisions.md](docs/decisions.md), and what is not built yet is in [docs/build-status.md](docs/build-status.md).

## Adding a pack

Blocks, properties and rules all come from packs. A new pack is a new folder under `src/packs/`, with no change to the rest of the code. [docs/packs.md](docs/packs.md) is the guide.

## Pull requests

Keep each pull request to one change, and give it a title that says what that change does. Say what you saw in the browser. If a change alters what a diagram file can hold, update [docs/diagram-file.md](docs/diagram-file.md); if it alters the core pack, run `npm run schema` so the schema is written again.

## The site

[sruja.ai](https://sruja.ai) is the latest commit on `main`. The workflow that checks every push and pull request, `.github/workflows/ci.yml`, builds the app after a push to `main` and publishes what it checked, if everything passed. There is one site and no staging site, so a change is live a few minutes after it is merged. It is static files served by GitHub Pages from this repository. The only thing that runs on a server is the share service, which is put out from `server/` onto Cloud Run and is told to the build by the `SHARE_SERVICE_URL` variable of the repository.

## Licence

By contributing, you agree that your contributions are licensed under the MIT Licence or the Apache Licence 2.0, the same as the project.

## Commit messages and releases

Give pull requests Conventional Commit titles and use those titles for squash commits. See [Releasing](docs/RELEASING.md) for versioning, release notes, and the release PR process.
