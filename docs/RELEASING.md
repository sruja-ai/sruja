# Releasing

Give pull requests Conventional Commit titles; Check validates them. When squash-merging, keep the title as the commit message. With other merge methods, each merged commit must follow the convention. Use: feat: for features, fix: for fixes, and ! or a BREAKING CHANGE: footer for incompatible changes. Write user-facing descriptions; review the generated notes for upgrade impact. GitHub's Revert button writes Revert "type(scope): …", which the title check rejects: retitle it as revert: type(scope): ….

While the project is 0.x, a breaking change raises the minor version (0.2.0), not the major one (1.0.0), because release-please-config.json sets bump-minor-pre-major.

After Check succeeds on a main push, Release Please opens or updates a release PR for qualifying commits. Review the version and changelog, then merge the release PR. A successful Check on that merge creates the Git tag and GitHub Release. Changes may be batched in one PR; this does not create a release for every commit. There is no npm publication.

The default GitHub token does not start CI for its own release PR. GitHub holds the pull request run of Check instead, and `main` requires its `check`, `server` and `conventional-title` jobs. The browser tests run after the merge, before the release is made. Before merging, open that held run for the current head and re-run it, then verify the results. Release Please updates the PR after each qualifying merge, so do this last. A manual run from the Actions tab may not satisfy the requirement. Manual runs do not deploy or create releases. Repository settings must allow Actions to create pull requests.

The manifest starts at the root package version 0.1.0 and the bootstrap commit limits the initial history. The root version is also used by the generated CLI package. The share service has separate package metadata and is not versioned by this configuration.
