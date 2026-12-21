# Sruja editor, standalone bundle {{VERSION}}

Built from commit {{COMMIT}}.

This archive holds the Sruja editor as plain static files. It draws systems, runs the
design-review questions, and saves each person's work in their own browser. It has no share
service, no sign-in and no other server of its own: the only address it asks for is the one
serving these files, except an address you paste in yourself (a policy fetched from a URL is
requested only when you ask for it). This notice is the short guide for a host with no outside
access; the full guide lives in the repository at `docs/standalone-deploy.md`.

## Check the archive

Before serving it, check it against the checksum file that came with it:

```sh
shasum -a 256 -c SHA256SUMS.txt   # macOS
sha256sum -c SHA256SUMS.txt       # Linux
```

## Serve it over HTTPS

Unpack the archive into a versioned folder (`/var/www/sruja-{{VERSION}}`), point a `sruja`
symlink at it, and serve the symlink:

```sh
ln -sfn /var/www/sruja-{{VERSION}} /var/www/sruja
```

Two worked examples; any server that follows the same rule will do.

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

    # Unknown paths go back to the app's own path. A rewrite to index.html would not do:
    # the files find each other by a path relative to the page, so a rewrite under another
    # path serves 404 assets.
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
    # The same certificate and key as above.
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

Serve under HTTPS with a certificate your own trust gives out. `http://localhost` is fine
for a quick look on the host itself.

## Upgrade

Unpack the new version beside the old one (`/var/www/sruja-<new>`), check its checksum, and
move the `sruja` symlink to it: the switch is the upgrade, and the old folder stays for a
rollback. Work each person keeps is stored in their browser against the site's origin, so it
is still there after an upgrade that keeps the same host and scheme. Before rolling back,
download the diagrams you need: an older build that cannot read a newer save sets it aside
and starts fresh.

## Where the work is kept, and where it can be lost

Everything a person keeps — the systems, diagrams and review progress — lives in their
browser's storage for this site's origin, and nowhere else. It is lost when the browser
storage is cleared, and it does not follow a change of origin: another host, another port,
or HTTP instead of HTTPS starts empty. Before moving to a new origin or clearing a browser,
download each top-level diagram you need (More → Download, or Ctrl/Cmd+S): a file carries the
diagram on screen and the diagrams it opens, not the rest. Open the files again with
Library → Open a file… on the new origin.

## What this build does not have

There is no Share row: making or opening a share link needs the share service, which this
build is not configured with. A share link opened here says it cannot be opened and asks
nothing outside this host. The hosted site keeps sharing; running the share service and
identity inside your own network is covered by later work on private team deployments.
