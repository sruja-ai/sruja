# Releasing

Give pull requests Conventional Commit titles; Check validates them. When squash-merging, keep the title as the commit message. With other merge methods, each merged commit must follow the convention. Use: feat: for features, fix: for fixes, and ! or a BREAKING CHANGE: footer for incompatible changes. Write user-facing descriptions; review the generated notes for upgrade impact. GitHub's Revert button writes Revert "type(scope): …", which the title check rejects: retitle it as revert: type(scope): ….

While the project is 0.x (pre-stable; the first stable release is `1.0.0`), a breaking change raises the minor version (0.2.0), not the major one (1.0.0), because release-please-config.json sets bump-minor-pre-major.

After Check succeeds on a main push, Release Please opens or updates a release PR for qualifying commits. Review the version and changelog, then merge the release PR. A successful Check on that merge creates a draft GitHub release. Keep `force-tag-creation` enabled so the tag exists before publication. Release CLI builds from that tag, verifies the package, uploads the signed provenance and archive, then publishes the draft. GitHub locks the assets at publication. npm publishing requires `NPM_PUBLISH_ENABLED=true` and runs only for the latest stable release.

If dispatch or publication fails, check the draft and tag against the release commit. Retry with `gh workflow run release-cli.yml --repo sruja-ai/sruja --ref sruja-v<version>` using the actual tag. A retry replaces both draft assets. Retrying an older stable draft publishes its files while preserving the newer GitHub Latest release and skipping npm. An unavailable or unrecognized latest tag leaves the draft unpublished. For an immutable release already published without assets, cut a new version.

The `release` job in `.github/workflows/ci.yml` runs Release Please with a short-lived installation token minted via GitHub Actions OIDC inside the `release-please` environment, so pull requests it opens or updates start `Check` automatically without manual approval. External fork PRs keep their existing approval requirement (`all_external_contributors`). `main` requires the `check`, `server`, `chromium`, and `conventional-title` jobs. Dispatching `release-cli.yml` for a new tag stays on `github.token`, keeping the App scoped to contents and pull requests only.

To recreate the Release Please authentication setup:

- Create a `release-please` environment on `sruja-ai/sruja` with no manual reviewers and a custom deployment branch policy allowing `main` only.
- Create a private org-owned GitHub App (`sruja-release-please`) under `sruja-ai` with webhooks disabled, no private key, `Metadata: Read`, `Contents: Read and write`, and `Pull requests: Read and write`. Install it on `sruja-ai/sruja` only.
- Add a workload federation policy for GitHub Actions (`https://token.actions.githubusercontent.com`, audience `https://github.com/login/oauth`) matching repository `sruja-ai/sruja`, workflow `.github/workflows/ci.yml`, branch `main`, trigger event `push`, and `environment_node_id` equal to the `release-please` environment's `node_id` (currently `EN_kwDOWQVmSs8AAAAHmeaPmA`). If you recreate the environment, fetch the new ID with `gh api repos/sruja-ai/sruja/environments/release-please --jq .node_id`. GitHub's preview UI reserves the string `environment` claim name, so use `environment_node_id`.
- Set `RELEASE_PLEASE_APP_CLIENT_ID` on the `release-please` environment to the App's Client ID (`Iv23liFangj9aqWtk907` for the current App). OIDC requires `client-id`, not the legacy numeric App ID.

If a release PR's `Check` run is ever held as `action_required` (for example, while changing or troubleshooting the App), inspect the run before approving it for the current head, or re-run the `release` job after fixing the federation policy. Manual runs from the Actions tab do not deploy or create releases.

The manifest starts at the root package version 0.1.0 and the bootstrap commit limits the initial history. The root version is also used by the generated CLI package. The share service has separate package metadata and is not versioned by this configuration.

## Check the public site

- Compare user-facing changes with the [features page](../site/features/index.html) and [quick start](../site/docs/index.html). Check menu names, account requirements and what works locally.
- For each feature release, add a dated highlight and a link to the tagged release in [What’s new](../site/whats-new/index.html). Describe one action a visitor can try. Keep unreleased changes out of the highlights.
- Run `bun run build:home` and `bun run test scripts/build-examples.test.mjs`. Check the relevant walkthrough on a phone and desktop.

## Preserve the released examples

After tagging, list the public samples with `git ls-tree -r <tag> -- examples docs/examples`.
For each new JSON blob, keep its exact bytes with `git show <tag>:<path>` under
`src/testing/corpus/releases/<tag>/<path>` for diagrams or
`src/testing/corpus/releaseInputs/<tag>/<path>` for other inputs. Skip blobs already archived.
Use only public examples with synthetic data.

Add a row to `FROZEN_FILES` in `src/io/releaseArchive.test.ts` for each new diagram.
For a new input format, add its reader to `src/io/releaseInputs.test.ts`.
Never edit an existing row or archived file. The required check rejects edits, renames and deletions
even when a pull request also updates the expected blob id. Run `bun run test` and investigate any
lost field before releasing another version.

## Publish the CLI package to npm

1. Keep the GitHub Actions repository variable `NPM_PUBLISH_ENABLED` unset for the first
   release. Use the [signed download instructions](cli.md#signed-download) to verify the new archive. Check
   its manifest for `@sruja/cli`, the release version, the public npm registry and no
   `private: true`. The old 0.18.0 archive is private and cannot be used.
2. As an authorized member of the npm organization `sruja`, enable two-factor authentication,
   run `npm login`, then `npm whoami`. For the initial publication, run
   `npm publish ./sruja-cli-<version>.tgz --access public --ignore-scripts --registry=https://registry.npmjs.org`
   on the verified archive. Keep the root project private.
3. When the next stable release is ready, open the npm package settings. Add GitHub Actions
   as a [trusted publisher](https://docs.npmjs.com/trusted-publishers/) for GitHub owner
   `sruja-ai`, repository `sruja`, workflow `release-cli.yml`. Leave the environment blank
   and permit direct publishing. Enable the repository variable `NPM_PUBLISH_ENABLED` with
   value `true`. Complete the first automated publish within two days of configuring trust.
4. The workflow uses OIDC and needs no npm token. It verifies the latest signed stable
   release, publishes that archive and compares the registry download byte for byte.
   Rerun a failed workflow on the same latest tag. If the bytes differ, investigate and
   release a corrected version under a new tag. Never overwrite an existing version.
