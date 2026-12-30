# Releasing

Give pull requests Conventional Commit titles; Check validates them. When squash-merging, keep the title as the commit message. With other merge methods, each merged commit must follow the convention. Use: feat: for features, fix: for fixes, and ! or a BREAKING CHANGE: footer for incompatible changes. Write user-facing descriptions; review the generated notes for upgrade impact. GitHub's Revert button writes Revert "type(scope): …", which the title check rejects: retitle it as revert: type(scope): ….

While the project is 0.x (pre-stable; the first stable release is `1.0.0`), a breaking change raises the minor version (0.2.0), not the major one (1.0.0), because release-please-config.json sets bump-minor-pre-major.

After Check succeeds on a main push, Release Please opens or updates a release PR for qualifying commits. Review the version and changelog, then merge the release PR. A successful Check on that merge creates the Git tag and GitHub Release. Changes may be batched in one PR; this does not create a release for every commit. There is no npm publication.

The default GitHub token does not start CI for its own release PR. GitHub holds the pull request run of Check instead, and `main` requires its `check`, `server` and `conventional-title` jobs. The browser tests run after the merge, before the release is made. Before merging, open that held run for the current head and re-run it, then verify the results. Release Please updates the PR after each qualifying merge, so do this last. A manual run from the Actions tab may not satisfy the requirement. Manual runs do not deploy or create releases. Repository settings must allow Actions to create pull requests.

The manifest starts at the root package version 0.1.0 and the bootstrap commit limits the initial history. The root version is also used by the generated CLI package. The share service has separate package metadata and is not versioned by this configuration.

## Check the public site

- Compare user-facing changes with the [features page](../site/features/index.html) and [quick start](../site/docs/index.html). Check menu names, account requirements and what works locally.
- For each feature release, add a dated highlight and a link to the tagged release in [What’s new](../site/whats-new/index.html). Describe one action a visitor can try. Keep unreleased changes out of the highlights.
- Run `npm run build:home` and `npm test -- scripts/build-examples.test.mjs`. Check the relevant walkthrough on a phone and desktop.

## Preserve the released examples

After tagging, list the public samples with `git ls-tree -r <tag> -- examples docs/examples`.
For each new JSON blob, keep its exact bytes with `git show <tag>:<path>` under
`src/testing/corpus/releases/<tag>/<path>` for diagrams or
`src/testing/corpus/releaseInputs/<tag>/<path>` for other inputs. Skip blobs already archived.
Use only public examples with synthetic data.

Add a row to `FROZEN_FILES` in `src/io/releaseArchive.test.ts` for each new diagram.
For a new input format, add its reader to `src/io/releaseInputs.test.ts`.
Never edit an existing row or archived file. The required check rejects edits, renames and deletions
even when a pull request also updates the expected blob id. Run `npm test` and investigate any
lost field before releasing another version.
