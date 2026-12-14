# Turning sharing on

Sharing by a link is built and not put out. It is one Cloudflare Worker in front of one R2 bucket
(`worker/`), and putting it out needs the owner's Cloudflare account. This page is the whole list:
six steps, each one command or one setting, and every key and name in one place. What the service
does and how it is built is in [`worker/README.md`](../worker/README.md); how a link works in the
app is in [the README](../README.md#share-links). Nothing here is written into the repository
except what is public.

Until step 6 is done, the app hides Share and says a diagram is kept in this browser only — a link
is offered only where there is a service to make it through. Nothing needs changing in the app.

## The checklist

- [ ] **1. Sign in to Cloudflare.**

  ```sh
  cd worker
  npx wrangler login
  npx wrangler whoami
  ```

  Check that the account printed is the one meant.

- [ ] **2. Make the bucket.**

  ```sh
  npx wrangler r2 bucket create sruja-shares
  ```

  The bucket is private: nothing reads it except through the Worker. An account that has not used
  R2 before is asked in the dashboard to turn R2 on, once.

- [ ] **3. Make the check that a person is here.** In the Cloudflare dashboard, under **Turnstile**,
  add a widget for the hostname `sruja.ai`. It gives two keys: a **site key**, which is public, and
  a **secret key**, which is not.

- [ ] **4. Keep the secret key as a secret, and write the site key into the Worker's settings.**

  ```sh
  npx wrangler secret put TURNSTILE_SECRET_KEY
  ```

  Paste the secret key when it asks; it is kept out of every file. Then, in
  `worker/wrangler.jsonc`, add the site key to `vars`:

  ```jsonc
  "TURNSTILE_SITE_KEY": "<the site key from step 3>",
  ```

  With both keys set and `ALLOWED_ORIGINS` naming `https://sruja.ai` (as `wrangler.jsonc` already
  does), every share is checked to be made by a person. With neither, a Worker put out keeps
  nothing and says it is not set up completely — without the check, anything could fill the bucket
  by script. So never put a Worker out that names only pages of this machine in
  `ALLOWED_ORIGINS`.

- [ ] **5. Put the Worker out.**

  ```sh
  npm run deploy
  ```

  It prints the Worker's own address, of the form
  `https://sruja-share.<account>.workers.dev`. Keep it for the next step. To check it is alive:
  `curl https://sruja-share.<account>.workers.dev/config` answers what it allows.

- [ ] **6. Tell the app where the service is.** In the repository on GitHub, under
  **Settings → Secrets and variables → Actions → Variables**, add a **variable** named
  `SHARE_SERVICE_URL` with the Worker's address from step 5. The next push to `main` rebuilds the
  site with it, and Share appears under **More**.

- [ ] **7. Worth making: take old shares away by themselves.** The service refuses a share once its
  year has run out, when that share is asked for. A lifecycle rule on the bucket takes such shares
  away without being asked: in the dashboard, under **R2 → sruja-shares → Settings**, add a
  lifecycle rule that deletes objects **367 days** after creation.

## The settings, in one place

| What | Where | Value |
| --- | --- | --- |
| The bucket | `wrangler.jsonc` → `r2_buckets`, and step 2 | `sruja-shares` |
| The pages that may use the service | `wrangler.jsonc` → `vars.ALLOWED_ORIGINS` | `https://sruja.ai` (add a page of your own only for trying it on this machine) |
| How long a link works | `wrangler.jsonc` → `vars.SHARE_DAYS` | `365` |
| The check that a person is here | Turnstile, for `sruja.ai` | a widget, made in step 3 |
| The widget's secret key | a Worker secret, in step 4 | `TURNSTILE_SECRET_KEY` |
| The widget's site key | `wrangler.jsonc` → `vars.TURNSTILE_SITE_KEY` | from step 3 |
| How often one address may share | `wrangler.jsonc` → `ratelimits` | 20 a minute |
| Where the app looks for the service | repository → Settings → Actions → Variables | `SHARE_SERVICE_URL` |

## What this does not do

- It does not put anything out on its own: every step above is run by whoever holds the account.
- It does not move what is already in the bucket, and there is nothing to move: the bucket is made
  in step 2.
- A link that was made while the service was off does not exist: Share is hidden until the service
  is named, so nobody can have made one.

The security review of the service — what it holds, what it refuses, and what is left for the
owner to do — is in [the sharing security page](security/share-links.md).
