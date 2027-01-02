# Share links: a review of their security

Reviewed on 13 December 2026, before the share service is put out. Two read the code: the agent that
wrote this page, and a second agent that reviewed the same code on its own. Every point the second
made was checked against the code by the first before it went in here. Five faults were found in the
service, and each is fixed in a pull request of its own. Nothing has been put out.

## What was reviewed

- `server/src/service.ts` and its tests (moved from `worker/src/` on 14 December), `server/src/gcsStore.ts`,
  `server/src/firestoreLimiter.ts`, `server/src/nodeAdapter.ts`, `server/src/main.ts`, `server/README.md`.
- The app's side: `src/io/share.ts`, `shareCrypto.ts`, `shareProtocol.ts`, `shareRecords.ts` and
  `personCheck.ts`, the sharing in `src/state/diagrams.ts`, `src/panels/ShareDialog.tsx`, and the
  following of a link in `src/App.tsx`.
- Tried as well as read: in Node, on a bucket that is a map; in Cloudflare's own runtime on this
  machine with `wrangler dev` (now removed); and against a container built from `server/Dockerfile`.

## How a link works

1. The app seals the diagram in the browser: AES-GCM, through the browser's own cryptography, with
   a key made for that link.
2. It sends the sealed bytes to the service under a name it made, with a word of its own that lets
   the share be replaced or taken away.
3. The link is the page's address with the name and the key after its `#`. A browser sends what is
   after the `#` to no server.
4. Whoever follows the link asks the service for the name, and opens the bytes with the key.

## What holds

- **The seal.** A key of 32 bytes and a fresh start of 12 bytes for every seal, an update included,
  and 16 bytes of proof at the end. Bytes changed on the way, or cut, or opened with another key, do
  not open (`src/io/shareCrypto.ts`).
- **The key goes nowhere but the link.** The app asks for a share by its name alone. Once the
  diagram is open, the link is taken out of the page's address with `history.replaceState`. The two
  links out of the status bar carry `rel="noopener noreferrer"`. The measurement never sees the
  address of a share — its query and fragment are stripped from whatever is sent — and error reports
  carry no page address and no share links. Both are documented on the privacy page.
- **A link preview cannot reach the sealed bytes.** A chat or mail program that looks at the link
  asks for the page, `https://sruja-ai.github.io/`, and never for the service. Only the app's own code asks
  the service, and only with the name from after the `#`.
- **Names and words.** A name is 12 random bytes and a word is 32. The word is never in a link. The
  service keeps its digest and compares in the same time whatever differs. Whoever has seen only a
  link can read it. They cannot replace it or stop it.
- **Who may write.** `Origin` is matched exactly against `ALLOWED_ORIGINS`, and never written back
  from what was asked. A page that was not named is refused a write, and its browser is not told it
  may read an answer.
- **What is opened is checked as a file is.** The opened bytes take the same path as an opened file,
  check by check. The diagrams are given new ids, so a shared diagram cannot land on the record of a
  link this browser made. Nothing in a diagram is drawn as HTML, and the SVG export escapes.
- **What the service keeps about a share**: the digest of its word, the day it was made and the day
  it stops. No address, no user agent, and no log line in the service's code. The address a request
  came from is used for the limit (hashed in Firestore, so no raw IP is kept) and handed to the
  check, and for nothing else. On Cloud Run the real client is the right-most entry of
  `X-Forwarded-For`, which Google's front end appends; what a caller named before it is ignored.

## Team links

A **team** link is not sealed. The server stores the diagram as JSON so a signed-in teammate can open it without a
key in the link. That is the mode: the person making it is told, in the Share sheet, "We can read that one."

- **Who may open one.** Someone signed in to the **same Google Workspace domain** as the maker, taken from Google's
  verified `hd` claim and copied onto their Firebase user at `POST /me/session`. Never from the part of the email
  after `@`. Older links and new links without an audience choice are open to that Workspace.
- **Named readers.** The owner can restrict a link from its first publish or later. Only the owner,
  publishers who accepted and named readers can read it or its history. An invitation
  or ownership offer alone gives no access. The service refuses a link if it cannot read its audience.
- **External review.** The owner of a named link can explicitly grant readers access in the same transaction as a version review request. The grant checks the access revision. An external reader needs a fresh verified Google sign-in with a matching Workspace domain or a personal Gmail identity. Their verified address must still match after account binding. They can read versions and reviews and decide on their assignments. They cannot publish, manage access, use team discussion or connect Slack. Remove external readers before switching to Workspace access.
- **Verified addresses.** A link can have up to 100 named readers. For Workspace members, the first account to read with
  a matching verified address keeps that place, even if its address changes. Seeing the link in the
  directory or a watch list also counts. A later holder of the address gets no rights from that grant.
  When the owner hands the link over, their account stays on the reader list.
- **Removing access.** Watching and listing give no rights. The service checks current access for each
  request, including directory counts, team names, page results and watch summaries. Remove both reader
  and publisher rights if someone has both. Earlier downloads, copies and messages cannot be recalled.
  The owner can see who changed access and when for the last 150 changes.
- **Team feedback.** Every teammate who can read the link can see its threads, including earlier messages
  from people who have lost access. Those people lose their view at once. Writers need a verified
  address. Readers see the address and time of each message. They can also see up to 25 recent
  task events per thread, including previous task text, owners, due dates and verification notes.
  Editing or clearing a task does not erase its history. The person who started a thread,
  the owner or an accepted publisher can resolve or reopen it. When a link has 100 threads,
  the next one replaces the thread that has been resolved the longest. If all are open, none are removed.
- **Where feedback goes.** The service stores threads apart from the diagram. They stay out of
  downloads, anonymous links, chat notices and the directory. The original words stay with a thread
  even after its version leaves history. Renewing a live link keeps its threads. Stopping it deletes
  them. Expiry hides them at once, even if Firestore removes them later. They never come back on a new link.
- **Notices of a discussion.** The service keeps, for each person, which threads they have not read, by id, and how
  many messages there were. It keeps no names, titles or message text there. Each read checks access again, so
  a person who lost access sees no entry and no count. An entry stays until its thread is read or its link ends,
  or for 90 days.
- **Version reviews.** A publisher can ask named people to approve one exact version. Everyone who can read the link
  sees who was asked, each decision with the address and time of the person who made it, and the reason they wrote.
  Earlier decisions stay on show beside later ones. They stay after the version itself has left the history, and after a
  reviewer has lost access to the link. That person can then neither see nor change them. When a reviewer is replaced,
  everyone who can read the link sees who did it, when, and both addresses. Only people who may ask for a
  review are told that a reviewer can no longer open the link. The person who asked and the person who published the
  version cannot review it.
- **Where reviews go.** The service stores them apart from the diagram. They stay out of downloads, anonymous links, chat
  notices and the directory. Renewing a live link keeps them. Stopping it deletes them. Expiry hides them at once, and
  publishing to an expired link starts with none.
- **Chat channels.** A restricted link sends no publish notices or test messages. The owner can remove
  saved channels. Widening access to the Workspace resumes notices for future publishes.
- **How old the sign-in is.** Team create, open, update and stop need a sign-in newer than seven days. A refresh
  token keeps minting ID tokens with the old `hd` for as long as the session lasts; Google does not tell us an account
  was suspended. A 401 asks the person to sign in again, which re-runs `/me/session`. My links and Watched links ask
  too, so an old sign-in never shows a list with the team links missing.
- **When someone leaves.** The seven days are the longest a person who has left can still open links, not the moment they
  lose access. An operator ends it at once by disabling their account in the Firebase console, under Authentication.
- **Whose address it is.** Firebase keeps the first address of an account when another Google account is linked to it. The
  service records the address Google verified for the linked account at sign-in, and trusts no other for a link that names people.
- **Wrong domain.** 403 `team`. No token at all: 404 `none` on a bare GET (so the link does not say it is a team link)
  and a clear "Sign in to open this team link" when the app is already following one.
- **Personal Google accounts** can make team links for named readers only, never for a Workspace or the directory.
  The owner names up to 100 verified Google addresses, from any Workspace or none. An account can make a
  new personal link while it owns fewer than 50 live ones. Taking over a link or renewing one is never refused for this.
- **What is kept.** Title, maker, domain, lifetime (30/90/365 days, default 90) and the diagram JSON. Each new version
  also keeps the address and the account id of the person who published it, so that they cannot review it under another
  address. No answer of the service gives an account id. No Google access token is stored. Drive's token client is a separate sign-in and stays in memory only.
- **Clients cannot write Firestore.** `server/firestore.rules` denies every read and write; only the Cloud Run
  service account writes. The live rules must be checked in the Firebase console after deploy
  (`docs/sharing-deploy.md`).
- **A team id cannot steal a sealed share,** and a sealed put cannot replace a team record.

## What was found and fixed

| | What was wrong | What is now | Pull request |
| --- | --- | --- | --- |
| 1 | With neither key of the check set, every put was kept from anywhere. The repository's own settings name `https://sruja-ai.github.io` and set no key, so a Worker put out before steps 3 and 4 of its README took what any script sent. | A put with no check is kept only where every page allowed is on this machine. Anywhere else it is refused as it is with half a check set up. | [#35](https://github.com/sruja-ai/sruja/pull/35) |
| 2 | A put was refused by size before being read only on what the sender said was coming. A sender that said nothing had it all read into the Worker's memory first: two and a half megabytes in the test, and up to 100 MB on the platform, against 128 MB for a Worker. | The body is read a piece at a time and counted. At the limit the rest of the request is cut off. | [#36](https://github.com/sruja-ai/sruja/pull/36) |
| 3 | The limit of twenty puts a minute was counted on a whole address. A connection is given a whole stretch of the newer addresses, billions of them, so each put could come from a fresh one. | The stretch is what is counted. | [#37](https://github.com/sruja-ai/sruja/pull/37) |
| 4 | Nothing was asked of what was put, beyond its size. The service was a store for any file under its own address. And what it gave back let a browser try to show it. | Only bytes shaped as a seal are kept. What is given back is an attachment that nothing may take for anything else, and none of the service's answers are left to a cache. | [#38](https://github.com/sruja-ai/sruja/pull/38) |
| 5 | On a put, the check was asked before the word was compared. A wrong word cost a question put to Cloudflare, every time. | The word is compared first. | [#39](https://github.com/sruja-ai/sruja/pull/39) |

The five are stacked, one on the next, and go in that order.

## For the owner to decide

**1. A link outlives its diagram.** Removing a diagram forgets this browser's note of its link and
leaves the share where it is. It goes on opening for up to a year, and nobody can update it or stop
it. The question before deleting says nothing of it. This was chosen on 12 December, and is written
in [the decisions](../decisions.md#sharing).

*Recommended:* the question before deleting a diagram that has a link says so, and offers to stop
the link with the diagram.

**2. A link this browser cannot keep a note of.** Where the browser keeps nothing, the sheet says
the link cannot be shown again. It cannot be stopped from here either, though the word was in hand a
moment before. The same is true of a diagram file opened on another machine.

*Recommended:* the sheet offers to stop the link while it is still open.

**3. Notes of links are kept for good.** Under `sruja:shares`, in plain text, sit the name, the key
and the word of every link made from this browser. A note whose day is over is kept as any other,
and **Share** then brings the same link back with the same key.

*Recommended:* a note goes when its day is over, so an old link stays stopped unless a new one is
made. Nothing else changes: a script on this page, or a person at this browser, can already read the
diagrams themselves, which are kept beside the notes.

**4. No bound on the blocks in a share.** A share may hold 512 kB, and nothing says how many blocks
that may be. Measured on a development build, in a hidden Chrome: a share that fills the limit opens
in 4.6 seconds with 4,950 blocks, and in 5.0 seconds with 3,300 blocks and 3,299 lines. Its first
paint is at 5.2 and 5.9 seconds. Whoever follows such a link waits, and cannot tell why.

*Recommended:* a share may hold at most 2,000 blocks. Beyond that the sheet says so, as it does for
size now.

**5. What abuse can cost.** Nothing in the service counts puts over the whole service. The bound is
Cloud Run's: at most five instances, each answering at most eighty requests at a time, with a rate
limit of twenty puts a minute per address (a stretch of the newer addresses counted as one). The
bucket is private, so nothing is read except through the service. A lifecycle rule deletes each share
after its year. Writes and storage on Cloud Storage and Firestore are metered; the scale this is
meant for is a rounding error.

Reaching the day's cap takes four addresses at twenty puts a minute. With the check on, each put
needs a token from the check. A browser has to get one, and a script driving browsers gets them
still, more slowly.

*Recommended:* two settings, written into the deploy checklist as steps and not as a note:
- A lifecycle rule on the bucket that deletes objects after 367 days (`server/infra/setup.sh` makes
  this). Without it a share nobody asks for again is kept for good, since the service takes away an
  expired share only when it is asked for.
- An alert on the bucket's storage and on its writes, at a tenth of the free amounts.

**6. How long a link lives.** A year from the last time its share was made, by choice on 12
December. If that is longer than was meant, `SHARE_DAYS` is the one setting.

## Worth knowing, and not changed

- **Keep the share key after the `#`.** Browsers omit this fragment from the `Referer` header.
  [Firebase Hosting](../../firebase.json) sets a Content Security Policy and uses
  `strict-origin-when-cross-origin` for the app. Requests to another HTTPS origin can send
  the app’s origin, while requests to the same origin can also send the path and query.
  Keep keys out of both.
- **A link that opens nothing stays in the address**, so it can be tried again. That was chosen, for
  a service that did not answer. After a link that was stopped, or a key that does not open it, the
  key stays too until the tab is closed.
- **A stopped link's name is free.** Whoever once saw a link can, after it has been stopped or has
  run out, keep something else under its name and sealed with its key. The old link then opens that.
  What it can open is a diagram, checked as a file is. Nothing runs.
- **An older version can be given back by whoever holds the bucket**, if versions are kept there:
  the key is the same on every update, and nothing in a seal says which version it is.
  Confidentiality does not rest on it: the holder cannot read either version.
- **The check's script runs in the page** of whoever makes a link, once the service asks for the
  check. It is Cloudflare's, from Cloudflare's own address, and it can read what any script on the
  page can.
- **Cloud Run's front end keeps what it keeps of any request**: the address, the time, the path with
  the share's name, and the size. The name alone opens nothing. The address that reaches the rate
  limit is the right-most `X-Forwarded-For` entry, which Google's front end appends.
- **Addresses of the older kind written in the newer one are counted together** by the limit, as
  `::ffff:203.0.113.7` is. Where it was, it would limit more and not less.
- **Optional Slack review actions.** A signed Slack interaction can act only for the recipient of a confirmed DM. The reviewer enables that assignment in Sruja for at most 24 hours, capped by the Google sign-in window. The service stores the Slack user ID with the notification and a permission tied to the reviewer UID, assignment, access revision and a random nonce. A new opt-in invalidates older forms. Each submission checks the linked account, session revocation time and current full workspace member by address, then checks access, installation, assignment, permission, pending status and version content in the write transaction. Slack processes the form text. The review stores up to five comments per reviewer and 50 per version with Slack view IDs for duplicate detection. Readers see the author, time and comment. Disabling the feature stops new actions while retaining the review.
- **Private Slack review notifications.** Each invited Google Workspace domain maps to one Slack team.
  The service stores one AES-GCM encrypted token per workspace, with a 30-day cutoff. It checks
  ownership and full membership before binding a link to an installation. Only metadata and an
  installation reference go on the link. Slack signs lifecycle events with HMAC-SHA256. The service
  verifies the raw body and a five-minute timestamp window before processing uninstall or bot
  revocation. Reinstalling cannot silently enable old links. The fixed callback page Slack sends the browser back to, `/slack/callback`, exchanges nothing:
  it checks the one-time `state` the service wrote for the link's owner (good for ten minutes,
  counted by address as an anonymous put is) and redirects the code and state to the app in the URL
  fragment alone. The app strips the fragment immediately and completes the connect with an
  authenticated `POST /s/<name>/slack` (`action: 'finish'`) from the owner's verified session.
  Before exchanging the code, the service atomically claims the pending state (`finishId`) so
  concurrent or replayed finishes exchange nothing, then confirms Slack's `authed_user.id` matches
  the owner's verified email as a full member of that workspace and confirms the installation matches
  the invited team ID. Changing link ownership deletes both
  `slack` and `slackPending` in the same transaction, and any stale grant from a previous owner is
  refused. Each notice revalidates the claim, installation, reviewer, decision and access in a
  transaction immediately before posting (a tiny window remains once handed to Slack), and settles
  or revokes only the matching claim, generation, installation and workspace. The app asks for three
  scopes alone: `chat:write`, `users:read.email`, and `users:read`, which Slack's own page says must
  be requested at the same time as `users:read.email` and which the service never calls a method of,
  so the install screen's *View people in a workspace* buys nothing but the address lookup; the
  person told is found by the address the review already names, and refused unless Slack returns a
  full member (`U…` or `W…` id) of that exact workspace (`team_id` required) holding exactly that
  address. The scopes Slack says it granted are kept with the installation, and a token held back
  one tells nobody. Nothing in it changes who may open a link. Off until a Slack app exists.
  [The service's notes](../../server/README.md#private-slack-notification-of-a-review) say the rest;
  an independent access review and a maintainer's approval of the credential are required before it
  is turned on.

## What could not be told from the code

- Whether the two keys of the check are set where the service is put out.
- The bucket's settings: a lifecycle rule, whether versions are kept, whether it is public.
- What Cloud Run's front end keeps of a request, and for how long.
- Whether the check insists on a token being used once; and on the hostname it was made for only when the service is
  given `TURNSTILE_HOSTNAME`. Without it, any host the site key is used on counts and must be reviewed.
- Whether the right-most `X-Forwarded-For` entry really is the real client on the deployed service.
  `server/scripts/smoke.ts` checks that a spoofed chain does not change the rate-limit key.

## Before the service is put out

1. The owner-only steps in [`docs/sharing-deploy.md`](../sharing-deploy.md). Since the first fix, a
   service put out without the two keys keeps nothing and says why, so the order no longer matters.
   That holds while no page of this machine is named in `ALLOWED_ORIGINS`: the rule goes by the
   pages named and not by where a request comes from, so a service put out with only those named,
   and no keys, would keep what a script sent. The repository's settings name `https://sruja-ai.github.io`
   alone.
2. The lifecycle rule, and the alert. The lifecycle rule is in `server/infra/setup.sh`; the alert is
   still for the owner.
3. The six decisions above, or a decision to leave them.
4. `server/scripts/smoke.ts` against the deployed address, and one round in a browser.
