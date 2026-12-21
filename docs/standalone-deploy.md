# Serving the editor inside a private network

The standalone bundle is the editor as plain static files: drawing, the review
questions, export and reimport, deep links between diagrams. It has no share
service, no identity and no other address to ask — the only requests it makes
are for its own files, from the server that holds it. It is the first piece of
[running Sruja on company
infrastructure](https://github.com/sruja-ai/sruja/issues/286): the share service
and identity for private team deployments come later.

This page is the whole list of what an administrator does. The bundle carries a
short `STANDALONE.md` of its own, since a host inside the network cannot reach
this repository.

## Make the bundle

From a checkout of the repository, on any machine with Node 24 and the
dependencies installed:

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
archive is never mistaken for the one that was already checked.

The build inside is the ordinary Vite build with every cloud setting taken out:
the packager clears the share-service and Firebase variables from the
environment and builds against an empty settings directory, so neither a
developer's `.env.local` nor an exported variable can turn a cloud path on in
the bundle. What follows is a bundle that asks for nothing beyond the host that
serves it.

`release-standalone/` is gitignored: the artifacts are made for copying out,
not for committing.

## Check and unpack it

Move the two files into the network by whatever channel carries files, then
check the archive against the checksum file that came with it:

```sh
shasum -a 256 -c SHA256SUMS.txt   # macOS
sha256sum -c SHA256SUMS.txt       # Linux
```

Unpack the archive into the folder the server will serve, for example
`/var/www/sruja-<version>`.

## Serve it over internal HTTPS

Point a static file server at the unpacked folder. Two worked examples; any
server that follows the same rule will do.

Nginx:

```nginx
server {
    listen 443 ssl;
    server_name sruja.internal.example;
    root /var/www/sruja-<version>;
    index index.html;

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
    root * /var/www/sruja-<version>
    # Unknown paths go back to the app's own path, for the same reason as above.
    @notfound {
        not path /assets/* /index.html /STANDALONE.md
        not file
    }
    redir @notfound /
    file_server
}
```

Serve under HTTPS with a certificate your own trust gives out. `http://localhost`
is fine for a quick look on the host itself.

## Upgrade

Unpack the new version beside the old one, check its checksum, and point the
server at the new folder — a symlink switch keeps the rollback to the old
folder instant:

```sh
ln -sfn /var/www/sruja-<new> /var/www/sruja && rm /var/www/sruja-<old>
```

Work each person keeps is stored in their browser against the site's origin, so
it is still there after an upgrade that keeps the same host and scheme. Nothing
in the bundle is per-version state.

## Where the work is kept, and where it can be lost

Everything a person keeps — the systems, diagrams and review progress — lives
in their browser's storage for this site's origin, under one key, and nowhere
else. It is lost when the browser storage is cleared, and it does not follow a
change of origin: another host, another port, or HTTP instead of HTTPS starts
empty. The app keeps a copy of the previous save for a month in case a
migration goes wrong, but that copy is in the same storage and follows the same
fate.

The file is the backup. Before moving to a new origin or clearing a browser,
download the diagram (More → Download, or Ctrl/Cmd+S) and keep the file
somewhere durable; on the new origin, open it again with Library → Open a
file…. Opening the file in a browser window also works: a diagram file dropped
anywhere on the page opens as a new diagram.

## What this build does not have

There is no Share row: making or opening a share link needs the share service,
which this build is not configured with. What a person sees when they follow a
share link here is the app's own refusal, "The share service did not answer. Try
the link again in a moment." — and it asks nothing outside the host, because
there is no service address to ask. A team link asks to sign in, and there is
no sign-in here to give it.

The hosted site keeps sharing as it is; nothing in this packaging changes the
build that goes out with `VITE_SHARE_SERVICE` set. Bringing team storage and
identity inside a private network is the next part of the private-deployment
work, not a setting on this bundle.

## How this is verified

`scripts/smoke-standalone.mjs` unpacks the archive, serves it from a folder of
its own with the redirect above, and walks it in a fresh browser with every
request that would leave the serving origin blocked and counted:

```sh
node scripts/package-standalone.mjs
node scripts/smoke-standalone.mjs
```

It creates a block, names it, reloads and finds the work back, follows the deep
link the app offers, downloads the diagram file and opens it again, opens an
unknown path and lands back at the app, follows a share link and reads the
refusal — and passes only when no request left the serving origin and no page
went wrong.
