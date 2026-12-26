# Serving the editor inside a private network

The standalone bundle is the editor as plain static files: drawing, the review
questions, export and reimport, deep links between diagrams. It has no share
service, no identity and no other address to ask on its own — the only requests
it makes are for its own files, from the server that holds it. An address you
paste in yourself is the exception: More → Check against a policy → Or fetch
one from an address fetches that URL only when you press Fetch, and the file
import beside it asks nothing. It is the first piece of
[running Sruja on company
infrastructure](https://github.com/sruja-ai/sruja/issues/286): the share service
and identity for private team deployments come later.

This page is the whole list of what an administrator does. The bundle carries a
short `STANDALONE.md` of its own, since a host inside the network cannot reach
this repository.

## Make the bundle

From a checkout of the repository, on a machine with Node 26 and the
dependencies installed. The packaging is tested on macOS; Windows is untested:

```sh
node scripts/package-standalone.mjs
```

Two files land in `release-standalone/`:

| File | What it is |
| --- | --- |
| `sruja-standalone-<version>.tar.gz` | The editor's static files plus the short `STANDALONE.md` |
| `SHA256SUMS.txt` | The archive's SHA-256 digest, in `sha256sum -c` shape |

`<version>` is the checkout's package version. Packaging refuses to replace an
existing archive of the same version unless `--force` is passed, so a rebuilt
archive is never mistaken for the one that was already checked. Package from a
release tag (`sruja-v<version>`) when you can: `main` keeps the same version
between releases, so two checkouts of different commits package to the same
archive name, and only the notice inside records the commit. GitHub releases do
not currently attach pre-built standalone tarballs, so package directly from the
release tag when you need two pinned archives.

The build inside is the ordinary Vite build with every Vite setting taken out:
the packager clears all `VITE_*` variables (the share service, Firebase, Google
Drive and the smoke-test hooks) and builds against an empty settings directory,
so neither a developer's `.env.local` nor an exported variable can turn a cloud
path on in the bundle. What follows is a bundle that, on its own, asks for
nothing beyond the host that serves it.

`release-standalone/` is gitignored: the artifacts are made for copying out,
not for committing.

## Check and unpack it

Move the two files into the network by whatever channel carries files, then
check the archive against the checksum file that came with it:

```sh
shasum -a 256 -c SHA256SUMS.txt   # macOS
sha256sum -c SHA256SUMS.txt       # Linux
```

Unpack the archive into a versioned folder, for example
`/var/www/sruja-<version>`.

## Serve it over internal HTTPS

Point a `sruja` symlink at the unpacked folder and serve the symlink, so an
upgrade is one switch of the link:

```sh
ln -sfn /var/www/sruja-<version> /var/www/sruja
```

Then point a static file server at it. Two worked examples; any server that
follows the same rule will do.

Nginx:

```nginx
server {
    listen 443 ssl;
    server_name sruja.internal.example;
    root /var/www/sruja;
    index index.html;

    # The certificate and key your own trust gave out.
    ssl_certificate     /etc/ssl/certs/sruja.crt;
    ssl_certificate_key /etc/ssl/private/sruja.key;

    # The app's root is a file, not a folder to test.
    location = / {
        try_files /index.html =404;
    }

    # Unknown paths go back to the app's own path. A rewrite to index.html
    # would not do: the files find each other by a path relative to the page,
    # so a rewrite under another path serves 404 assets.
    location / {
        try_files $uri @root;
    }
    location @root {
        return 302 /;
    }
}
```

Caddy:

```caddy
sruja.internal.example {
    root * /var/www/sruja
    # The same certificate and key as above: without them Caddy would get a public
    # certificate for a public-looking name, or issue its own for .internal, which
    # other machines do not trust.
    tls /etc/ssl/certs/sruja.crt /etc/ssl/private/sruja.key
    # Unknown paths go back to the app's own path, for the same reason as above.
    @notfound {
        not path / /assets/* /index.html /STANDALONE.md
        not file
    }
    redir @notfound /
    file_server
}
```

Serve under HTTPS with a certificate your own trust gives out. `http://localhost`
is fine for a quick look on the host itself.

## Upgrade

Unpack the new version beside the old one, check its checksum, and move the
symlink to it — the switch is the upgrade, and the old folder stays where it is
for a rollback:

```sh
ln -sfn /var/www/sruja-<new> /var/www/sruja
```

A rollback is the same command with the old folder. Remove an old folder once
the new one has proven itself.

Work each person keeps is stored in their browser against the site's origin, so
it is still there after an upgrade that keeps the same host and scheme. Nothing
in the bundle is per-version state.

Before rolling back to an older build, download the diagrams you need: a save
that the older build cannot read is set aside (a copy is kept) and the app
starts fresh instead of opening it.

## Where the work is kept, and where it can be lost

Everything a person keeps — the systems, diagrams and review progress — lives
in their browser's storage for this site's origin, and nowhere else. It is lost
when the browser storage is cleared, and it does not follow a change of origin:
another host, another port, or HTTP instead of HTTPS starts empty. The app
keeps a copy of the previous save, and a migrated save's backup for a month, in
case something goes wrong, but those copies are in the same storage and follow
the same fate.

The file is the backup. A download carries the diagram on screen and the
diagrams it opens, not everything the browser keeps: before moving to a new
origin or clearing a browser, download each top-level diagram you need
(More → Download, or Ctrl/Cmd+S), and keep the files somewhere durable. On the
new origin, open each file again with Library → Open a file…. Opening the file
in a browser window also works: a diagram file dropped anywhere on the page
opens as a new diagram.

## What this build does not have

There is no Share row: making or opening a share link needs the share service,
which this build is not configured with. What a person sees when they follow a
share link here is the app's own refusal, "The share service did not answer. Try
the link again in a moment." — and it asks nothing outside the host, because
there is no service address to ask. A team link does not ask to sign in: it
says there is no sign-in here to give it.

The hosted site keeps sharing as it is; nothing in this packaging changes the
build that goes out with `VITE_SHARE_SERVICE` set. Bringing team storage and
identity inside a private network is the next part of the private-deployment
work, not a setting on this bundle.

| Capability | Standalone bundle | Requires separate service or access |
| --- | --- | --- |
| Drawing, review questions, and local deep links | Included (browser-local storage) | No |
| Diagram JSON download and reimport backup | Included (local files) | No |
| Check against a policy file | Included (local file import) | No |
| Fetch a policy from a URL | Only when a user enters a URL and clicks Fetch | Outbound access to that URL |
| Share / Publish links | Hidden; opening a link refuses locally | Share service (`#288`) |
| Team links, sign-in, discussions, and version history | Unavailable; no sign-in prompt | Share service and identity (`#288`, `#289`) |
| Save to / open from Google Drive | Hidden | Google Drive configuration |

## How this is verified

`scripts/smoke-standalone.mjs` unpacks the archive, serves it from a folder of
its own with the redirect above, and walks it in a fresh browser with every
request that would leave the serving origin blocked and counted:

```sh
npx playwright install chromium   # once, where the browser is not installed yet
node scripts/package-standalone.mjs
node scripts/smoke-standalone.mjs
```

It verifies a sibling `SHA256SUMS.txt` when present (requiring exactly one
matching entry and rejecting a tampered or mismatched hash); in single-archive
mode, a missing `SHA256SUMS.txt` is still allowed for compatibility and logged as
`checksum not checked`. It creates a block, names it, reloads and finds the work
back,
follows the deep link the app offers, downloads the diagram file and opens it
again into an empty diagram, opens an unknown path and lands back at the app,
follows a share link and reads the refusal, fetches a policy address it types
while importing a local policy file instead, and restores two unrelated diagrams
in a fresh browser — and passes only when the sole request outside the serving
origin is that policy address, no cloud row was offered and no page went wrong.

To rehearse an upgrade and rollback between two pinned archives on the same
origin using the documented symlink switch:

```sh
SMOKE_STANDALONE=/path/to/old/sruja-standalone-<old>.tar.gz \
SMOKE_STANDALONE_UPGRADE=/path/to/new/sruja-standalone-<new>.tar.gz \
node scripts/smoke-standalone.mjs
```

The rehearsal requires a sibling `SHA256SUMS.txt` beside **both** archives,
each with exactly one matching entry and a valid SHA-256 digest, before
launching Chromium or extracting either archive. It unpacks both releases beside
a `sruja` symlink, serves the symlink with `Cache-Control: no-store` and
per-request path resolution, runs the full walk on the original release,
switches the symlink to the upgrade and checks `/STANDALONE.md`, saved diagrams,
storage keys and Review-tab findings, switches back to the original archive and
asserts zero diagram or finding loss, restores the untouched pre-upgrade JSON
backups in a fresh browser context, and runs the startup-failure check.

## Verified upgrade and rollback rehearsal (#874)

Recorded on macOS with Node `v26.11.0` and headless Chromium `160.0.8195.19`
using two clean release tags built with `node scripts/package-standalone.mjs`:

| Release tag | Commit | Archive size | SHA-256 | Packaging time |
| --- | --- | --- | --- | --- |
| `sruja-v0.11.1` | `e0f24cae` | 1,189,338 bytes | `513a2a27c30e37a0b5efb4574281dbb7fec0124aedd9e11910466d383f8b7adc` | 1.14 s |
| `sruja-v0.12.0` | `5395e761` | 1,240,244 bytes | `8fc9b8c20b9625274d20f3a31e90c5b4b53a43e71898f0d6fbec7c51005de6d8` | 0.63 s |

### Manual vs automated steps

- **Manual:** check out each release tag in an isolated temporary worktree, run
  `node scripts/package-standalone.mjs`, confirm `shasum -a 256 -c SHA256SUMS.txt`,
  and invoke `scripts/smoke-standalone.mjs` with `SMOKE_STANDALONE` and
  `SMOKE_STANDALONE_UPGRADE` (plus negative upgrade-mode checks for a missing
  manifest on either side, wrong checksum on either side, missing entry, and
  duplicate entry, and a legacy single-archive run with no `SHA256SUMS.txt`).
- **Automated (`scripts/smoke-standalone.mjs`):** checksum check, unpack and
  `ln -sfn` install, baseline offline walk, symlink upgrade to `0.12.0`,
  diagram/finding comparison, symlink rollback to `0.11.1`, untouched backup
  restore in a fresh context, and startup-failure recovery check.

### Results and timings

| Phase | Elapsed | Storage / data result | Network observations |
| --- | --- | --- | --- |
| Unpack both archives and link `sruja` | 61 ms | `STANDALONE.md` reports `sruja-v0.11.1` | Local filesystem only |
| Baseline walk (`0.11.1`) | 1,662 ms | Edit, reload, deep link, export, reimport, unknown-path redirect, share refusal, and local policy import passed | 193 same-origin; 1 blocked outside (`https://example.invalid/policy.json`, typed by the test) |
| Upgrade (`0.11.1` → `0.12.0`) | 325 ms | `STANDALONE.md` switched to `sruja-v0.12.0`; storage keys unchanged (`sruja`, `sruja:previous`, `sruja:tips`), no `sruja:unreadable`; no cloud rows | 183 same-origin across upgrade+rollback; 0 outside requests |
| Rollback (`0.12.0` → `0.11.1`) | 266 ms | `STANDALONE.md` returned to `sruja-v0.11.1`; storage keys unchanged; zero diagrams or findings lost | Included in upgrade+rollback count above; 0 outside requests |
| Untouched backup restore (fresh browser on `0.11.1`) | 455 ms | Both pre-upgrade JSON backups restored with matching node content, edge counts, and Review-tab findings (fresh local diagram IDs generated on import) | 75 same-origin; 0 outside requests |

Total automated rehearsal runtime (including startup-failure checks): **11.22 s**.
Zero page errors and zero unintended external requests occurred in any phase.

Synthetic findings comparison across `0.11.1` → `0.12.0` → `0.11.1`:
- `Orders service` (single default Service block): 0 unchanged, 0 added, 0 removed.
- `Payments service` (single default Database block): 2 unchanged
  (`core-db-no-replica` high, `core-db-no-backup` warn), 0 added, 0 removed.

### Simulation limits

- Served over loopback HTTP (`http://127.0.0.1:<port>/`) with Node's static
  server rather than internal HTTPS with a company CA and Nginx or Caddy.
- Outbound isolation used Playwright route interception (`abort('blockedbyclient')`)
  instead of an OS firewall, air-gapped VLAN, or proxy deny policy.
- Ran on one macOS developer host with headless Chromium rather than a separate
  clean Linux VM or enterprise-managed browser profile.
- Exercised two single-block synthetic diagrams (no cross-diagram edges, no team
  service, no identity provider); full team-service upgrade and recovery remains
  under `#290`.
- Tested rollback from `0.12.0` before writing a new `0.12.0`-only save format
  field; older builds still require downloading backups before rollback in case
  a future release changes the saved schema.
- GitHub release tags do not attach pre-built standalone tarballs, so the two
  pinned archives were packaged locally from those exact tags.
