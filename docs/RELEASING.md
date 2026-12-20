# Releasing

Give pull requests Conventional Commit titles; Check validates them. When squash-merging, keep the title as the commit message. With other merge methods, each merged commit must follow the convention. Use: feat: for features, fix: for fixes, and ! or a BREAKING CHANGE: footer for incompatible changes. Write user-facing descriptions; review the generated notes for upgrade impact.

After Check succeeds on a main push, Release Please opens or updates a release PR for qualifying commits. Review the version and changelog, then merge the release PR. A successful Check on that merge creates the Git tag and GitHub Release. Changes may be batched in one PR; this does not create a release for every commit. There is no npm publication.

The default GitHub token does not start CI for its own release PR. Before merging, run Check from the Actions tab with the release PR branch selected and verify the results for its current head. Check can now be run manually; manual runs do not deploy or create releases. Repository settings must allow Actions to create pull requests.

The manifest starts at the root package version 0.1.0 and the bootstrap commit limits the initial history. The root version is also used by the generated CLI package. The share service has separate package metadata and is not versioned by this configuration.
