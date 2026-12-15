# The share service

One Cloud Run service in front of one private Cloud Storage bucket, and nothing else. It gives a diagram a link that
anyone can open. It is the only part of Sruja that runs on a server, and it holds no diagram it can read. The app seals
a diagram in the browser before sending it, with a key that travels in the link and nowhere else. What the service
keeps is sealed bytes under a name the app chose.

```sh
PUT /s/<name>       keeps sealed bytes, on a word that lets them be replaced      201, or 200 when it replaced some
GET /s/<name>       gives them back to anyone who asks                            200, or 404
DELETE /s/<name>    takes them away, on the same word                             204
GET /config         says what it asks for and what it allows                     200
GET /health         says the process is up (for Cloud Run)                       200
```

`src/service.ts` is the whole of the protocol. It is plain TypeScript on the web `Request`/`Response` API and a small
`ObjectStore` interface. `src/gcsStore.ts` is the bucket, `src/firestoreLimiter.ts` is the count of shares per minute,
`src/nodeAdapter.ts` and `src/main.ts` put it on Node for Cloud Run. Tests run with `npm test` in this folder.

Team links are the one kind of share the service can read: a link told to a Workspace keeps the diagram itself, so it
can keep a history. `PUT /s/<name>` publishes a version, and will not replace one it was not shown (the `If-Match`
header names the version that is live now; otherwise 409 `version`); `GET /s/<name>/head` says which version is live;
`GET /s/<name>/versions` lists the history with no diagram bodies in it; `GET /s/<name>/versions/<n>` gives one
version back; `PUT` and `DELETE /s/<name>/watch` follow a link and leave it; `GET /me/watching` lists every live team
link the person watches; and under `PUT /s/<name>/hooks` the link's owner wires the chat channels a publish is told
on, taken only from the incoming-webhook hosts of Google Chat, Slack, Teams and Logic Apps. Every one of these paths
asks for a Firebase sign-in from the link's own Workspace: with no token, a bare read is 404 `none`, like a name
nothing was kept under; a token that is not one or has run out is 401; a sign-in from another Workspace is
403 `team`; and the channels are the owner's alone. Each version, watcher doc and channel doc is given the expiry its link had at its own
moment, and the Firestore setup turns the TTL policy on `versions.expiresAt`, `watchers.expiresAt` and
`hooks.expiresAt`, so a history goes away when its link does. The watching list asks across every link's watchers at
once, so the setup also makes an index for `watchers.uid` — run `server/infra/setup.sh` again on a project that
already exists to have it made.

## What it refuses

| When | It answers |
| --- | --- |
| More is sent than one share may hold (512 kB). | 413, and keeps nothing. Beyond that nothing is read, whatever the sender says is coming. |
| No word is sent, or another word than the one the share was made with. | 400 or 403. |
| What is put is not shaped as a sealed diagram: it does not start as one, or is too short to hold one. | 400, and keeps nothing. |
| A browser on a page that was not named in `ALLOWED_ORIGINS` writes to it. | 403. |
| More than 20 shares are made from one address in a minute. A stretch of the newer addresses counts as one, since one connection is given a whole stretch. | 429. |
| The proof of a person is missing or does not hold, where a check is set up. | 403. |
| Only half of a check is set up. | 503, rather than keep with no check. |
| No check is set up, and a page that is not on this machine is allowed to write to it. | 503, the same. Without a check it keeps only for this machine. |
| A share is asked for after its year ran out. | 404, and the share is taken away. |

A word is kept as its digest, so no one with the bucket can read one. A share is given a new year each time it is
replaced. The bucket is never public; only the Cloud Run service account can read or write it.

## Run it from here

You need Node 24 or newer, and the Firestore emulator for the limiter tests (`gcloud emulators firestore start`).

```sh
npm install
FIRESTORE_EMULATOR_HOST=127.0.0.1:8081 npm test
```

To run the service itself on this machine, name a bucket and the pages the app is served from. Turnstile's test pair
always holds and works on `localhost`: its site key is `1x00000000000000000000AA` and its secret key
`1x0000000000000000000000000000000AA`. Without the two keys the service keeps a share only where every page named in
`ALLOWED_ORIGINS` is on this machine.

```sh
export BUCKET=my-local-or-test-bucket
export ALLOWED_ORIGINS=http://localhost:5173
export SHARE_DAYS=365
export TURNSTILE_SITE_KEY=1x00000000000000000000AA
export TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
npm run dev                                 # http://localhost:8080
```

The app is told where the service is when it is run:

```sh
VITE_SHARE_SERVICE=http://localhost:8080 npm run dev      # from the root
```

Then **More → Share** offers a link.

### As a container

The image is built from the repository root, because the service imports `src/io/shareProtocol.ts`:

```sh
docker build -f server/Dockerfile -t sruja-share .
docker run --rm -p 8080:8080 \
  -e BUCKET=my-local-or-test-bucket \
  -e ALLOWED_ORIGINS=http://localhost:5173 \
  -e SHARE_DAYS=365 \
  -e TURNSTILE_SITE_KEY=1x00000000000000000000AA \
  -e TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA \
  sruja-share
```

## Put it out

The owner-only steps, with the exact commands, are in
[`docs/sharing-deploy.md`](../docs/sharing-deploy.md). In short: one GCP project, one region for Cloud Run, the bucket
and Firestore, a private bucket with a lifecycle rule that deletes each share after its year, a service account with
access to that bucket alone, the Turnstile secret in Secret Manager, and a GitHub Actions deploy that uses Workload
Identity Federation and no stored keys. The Cloud Run service is serverless: it scales to zero when no one is sharing,
and is capped at five instances.

## What it costs

Nothing at the scale this is meant for. Cloud Run scales to zero when idle. A diagram of forty blocks is a share of
15 kB; the bucket holds those shares and nothing else.
