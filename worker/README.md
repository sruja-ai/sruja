# The share service

One Cloudflare Worker in front of one R2 bucket, and nothing else. It gives a diagram a link that anyone can open.

It is the only part of Sruja that runs on a server, and it holds no diagram it can read. The app seals a diagram in
the browser before sending it, with a key that travels in the link and nowhere else. What the service keeps is
sealed bytes under a name the app chose.

```sh
PUT /s/<name>       keeps sealed bytes, on a word that lets them be replaced      201, or 200 when it replaced some
GET /s/<name>       gives them back to anyone who asks                            200, or 404
DELETE /s/<name>    takes them away, on the same word                             204
GET /config         says what it asks for and what it allows                     200
```

`src/service.ts` is all of it. Its tests are beside it and run with the app's (`npm test` at the root), on a bucket
that is a map.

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
replaced.

## Run it from here

```sh
npm install
cp .dev.vars.example .dev.vars
npm run dev                      # http://localhost:8787
```

`wrangler dev` runs the Worker in Cloudflare's own runtime on this machine, with a bucket that is a local stand-in,
and signs in to nothing. The copy of `.dev.vars` is left out of the repository. It names the addresses the app is run
from, and can carry the two halves of the check that a person is here. Cloudflare publishes a test pair that always
holds and works on `localhost`: its site key is `1x00000000000000000000AA` and its secret key
`1x0000000000000000000000000000000AA`.

The app is told where the service is when it is run:

```sh
VITE_SHARE_SERVICE=http://localhost:8787 npm run dev      # from the root
```

Then **More → Share** offers a link.

## Put it out

Each step is one command or one setting. Nothing here is written into the repository except what is public.

1. **Sign in.** `npx wrangler login` opens a browser. Check with `npx wrangler whoami` that it is the account meant.
2. **Make the bucket.** `npx wrangler r2 bucket create sruja-shares`. It is private: nothing reads it except through
   the Worker. An account that has not used R2 before is asked in the dashboard to turn it on.
3. **Make the check that a person is here.** In the dashboard, under Turnstile, add a widget for the hostname
   `sruja.ai`. It gives two keys.
4. **Keep its secret key as a secret.** `npx wrangler secret put TURNSTILE_SECRET_KEY` asks for it and keeps it out
   of every file. Write its site key into `wrangler.jsonc`, as `TURNSTILE_SITE_KEY`.

   With both, every share is checked. With neither, the service keeps a share only where every page named in
   `ALLOWED_ORIGINS` is on this machine, as `.dev.vars` has it. Put out with `https://sruja.ai` named, it keeps
   nothing and says it is not set up completely: without the check, anything could fill the bucket by script. With
   one alone the service keeps nothing and says why.

   So a Worker that is put out must never name only the pages of this machine. That rule goes by the pages named
   and not by where a request comes from, and one from nowhere in particular is taken, as one from a terminal is.
   With such pages named and no keys, a script could keep what it liked.
5. **Put the Worker out.** `npm run deploy`. It prints the Worker's own address, of the form
   `https://sruja-share.<account>.workers.dev`.
6. **Tell the app.** In the repository, under Settings → Secrets and variables → Actions → Variables, add
   `SHARE_SERVICE_URL` with that address. The workflow hands it to the build as `VITE_SHARE_SERVICE`. Until it is
   set, the site has no Share row: a link is offered only where there is a service to make it through.

One more setting is worth making: a lifecycle rule on the bucket that deletes objects after 367 days. The service
refuses a share once its year has run out, when that share is asked for. The rule takes such shares away without
being asked, so nothing is kept for good.

## What it costs

Nothing at the scale this is meant for. On the free plans, a Worker answers 100,000 requests a day, and a bucket
holds 10 GB for a month with a million writes and ten million reads. A diagram of forty blocks is a share of 15 kB.

## If the address changes

`ALLOWED_ORIGINS` in `wrangler.jsonc` names the pages that may use the service from a browser. A page on another
address is answered, but a browser on it is not told it may read the answer, and may not write. The domain of the
site is not on Cloudflare, so the Worker has its own address under `workers.dev` and not one under `sruja.ai`.
