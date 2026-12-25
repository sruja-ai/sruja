# 20. Watching team links

Proposed on 15 December 2026, for the owner's approval. W.1 through W.4 are built (15 December);
W.5, email, is not. See [the build status](../build-status.md).

From the owner, 15 December 2026: now that there are team links, should people be able to watch a
diagram, so that whenever the architecture changes its watchers are told? How hard is it, and does
it need email?

## Why

A change to an architecture matters most to the people who did not make it: the teams whose
services depend on the one that changed, platform and on-call engineers, and security. "Payments now
writes to a new queue" is exactly the news they miss today, until it breaks something. Watching turns
a team link from a picture sent once into the place a team keeps up with its system. It is also what
makes Sruja part of a team's week rather than something opened before one meeting.

## What there is now

Checked against the code on 15 December 2026:

- **A team link is a snapshot.** The service keeps one Firestore document per link, `shares/{id}`,
  with the diagram inline as `diagramJson` (`server/src/records.ts`). The size cap is the same as for
  any share, 512 kB.
- **The server already lets the owner replace it.** `PUT /s/{id}` with a JSON body and a fresh
  sign-in from the same owner overwrites the document (`putTeam` in `server/src/service.ts`). Nothing
  earlier is kept.
- **The app does not offer it.** The Share sheet shows **Update link** for anonymous links only.
  Commit `3b1a475` took out the sheet's promise that "every update starts the clock again" for team
  links, because no update was offered.
- **An opened team link is a copy.** It opens as a new diagram in the teammate's browser and is not
  tied to the link afterwards. A later change by the owner never reaches it.
- **Compare designs** (`compareDesigns` in `src/io/compare.ts`) says which **questions** one design
  settles, keeps and adds against another. It says nothing about blocks or connections.
- **Who is signed in is known.** Firebase Auth gives the server each person's uid, verified email
  and Workspace domain (`hd`).
- **Anonymous links cannot be watched, now or later.** The server cannot read them and no one is
  signed in on them, so there is nothing to summarise and no one to tell. This spec is about team
  links only.

So "the architecture changed" has, today, no shared moment to hang a notice on. W.1 makes one.

## The idea

**The owner publishes; watchers are told.** Editing stays where it is, in the owner's browser, with
undo and no network. When the owner is ready, **Publish update** sends a new version of the team
link with a one-line note. That deliberate moment is what watchers hear about, never each edit, which
keeps notices few and meaningful.

Five steps, each useful alone. W.1 to W.3 need no outside service and no email.

| Step | What | Size |
| --- | --- | --- |
| W.1 | Team links that stay up to date, with versions | Medium: the most work, and every team feature needs it |
| W.2 | What changed, said with each version | Small to medium: a new diff of structure, beside the existing comparison of questions |
| W.3 | Watch, and "updated since you looked" in the app | Small |
| W.4 | A chat channel told: Google Chat, Slack or Teams | Small |
| W.5 | An email digest | Medium, plus setup only the owner can do |

## W.1 Team links that stay up to date

**Publishing.** In the Share sheet, once a team link exists for the open diagram, the button reads
**Publish update**, with an optional field "What changed, in a line" (at most 140 characters). It
sends the diagram as today, with the note. Only the link's owner may publish, as the server already
enforces. Publishing restarts the link's 90 days, and the sheet says so again.

**Versions.** The server keeps each publish as a version:

```
shares/{id}                       the latest, as today, plus "version": 7
shares/{id}/versions/{n}          { diagramJson, note, summary, publishedAt, publishedBy }
```

- `n` counts from 1. The first make of a link is version 1.
- The latest 20 versions are kept; publishing a 21st deletes the oldest in the same transaction.
- A version expires with its link. Firestore's TTL policy is set on the `versions` collection group
  too (`server/infra/setup.sh`).
- Two publishes at once: the second is refused with `409 version`, and the sheet offers to reload the
  latest first. The browser sends the version it last saw, as `If-Match`.

**Opening.** A team link always opens its latest version. `GET /s/{id}` answers with `version` and
`publishedAt` beside the diagram.

**A copy remembers where it came from.** A diagram opened from a team link keeps
`"origin": { "share": "<id>", "version": 7 }` in this browser (not in a downloaded file). When it is
opened again, or the window comes back into focus, the app asks `GET /s/{id}/head`, a small answer
with only `version`, `publishedAt` and the note. If a newer version exists, a bar says: **"A newer
version, 9, was published on 14 Dec: Payments now writes to the outbox. Open it beside this one"**.
Opening it adds a new diagram; nothing the teammate changed is written over.

**Version history.** The Share sheet, for the owner, and the bar, for anyone on the team, open a list
of versions: number, date, who, note. Any version opens as a new diagram, read only until it is
changed.

**Done when.**

- The owner publishes three times; a teammate who opened version 1 sees the bar for version 3 on
  returning, and opens it beside their copy.
- A 21st publish leaves exactly 20 versions.
- Two tabs publishing at once: one succeeds, the other gets the reload offer.
- The smoke script checks `head`, `If-Match` and a teammate from another domain refused at every new
  path.

## W.2 What changed

**What is said.** Each publish carries a summary of the change from the version before it:

| Part | Example |
| --- | --- |
| Blocks added, removed, renamed | + Outbox (queue) · − Legacy cron · Orders DB → Orders store |
| Connections added, removed, changed | + Payments service → Outbox (sends) · Payments → Stripe: timeout set |
| Questions | 2 settled · 1 new: "What happens if the outbox is full?" |
| Diagrams beneath | + "Payments service, inside" |

**How it is worked out.**

- A new pure function, `diffDesigns(before, after)` in `src/io/compare.ts`, compares blocks and
  connections by id. A block whose id is kept but whose name changed is a rename, not a removal and an
  addition.
- Questions use the existing `compareDesigns`.
- The browser works the summary out at publish, from the version it last saw, and sends it with the
  diagram. The server stores it as sent. Team members are trusted with the link already, and the
  server stays free of the rule engine.
- A summary is at most 20 lines; the rest is "and 14 more changes", which the version list shows in
  full.

**Shown.** In the publish sheet before sending, so the owner sees what watchers will be told; in the
newer-version bar; in the version list; and, from W.3 on, in every notice.

**Done when.** `diffDesigns` has tests for add, remove, rename, a connection's kind or timeout
changed, a block moved into a group, and a diagram beneath added. The summary of the order example
with one queue added reads as a person would write it.

## W.3 Watch, inside the app

**Watching.** On a team link, signed in to its Workspace:

- A **Watch** button sits in the newer-version bar, in the version list, and under the link in the
  Share sheet. It reads **Watching** once pressed; pressing again stops.
- The owner watches their own links from the start, and can stop.
- No one else is made a watcher without pressing Watch.

```
shares/{id}/watchers/{uid}   { email, since, lastSeenVersion, channel: "app" | "email-daily" | "email-each" }
```

**Told in the app.** **My links** grows a second list, **Watching**: each link with its title, its
latest version and, where that is past `lastSeenVersion`, a dot and the summary. Opening the link
sets `lastSeenVersion`. The count of links with something unseen sits on the button that opens My
links.

**Who can watch.** Anyone who can open the link: signed in, same `hd` as the link's `teamDomain`.
The server checks this on every watch, and again before every notice, so someone who has left the
Workspace stops hearing about it.

**Done when.** A teammate watches; the owner publishes; the teammate's Watching list shows a dot and
the summary on their next visit, and loses the dot when they open the link. Someone from another
domain cannot watch. Stopping a link deletes its watchers.

## W.4 A chat channel told

Many teams would rather see a change in their channel than in anyone's inbox, and it costs far less
to build than email.

**Set up.** The owner, in the Share sheet under **Tell a channel**, pastes an incoming webhook URL
from Google Chat, Slack or Microsoft Teams, and presses **Send a test**. A link has at most three.

**Sent.** On each publish with **Publish and notify** (W.5 says why not every publish):

> **Orders platform** — version 9 by Asha
> Payments now writes to the outbox.
> + Outbox (queue) · + Payments service → Outbox · 2 questions settled, 1 new
> Open in Sruja ›

Only the title, the version, who, the note, the summary and the link. Never the diagram.

**Security.**

- A webhook URL is a secret. It is kept in `shares/{id}/hooks/{n}`, written and read only by the
  server; the app sees only its host and last four characters.
- Only these hosts are accepted, so the service cannot be made to call anywhere else:
  `chat.googleapis.com`, `hooks.slack.com`, and Teams' `*.webhook.office.com` and
  `*.logic.azure.com`.
- A hook that fails three times in a row is switched off, and the owner sees why in the sheet.
- Sent from Cloud Run after the publish is answered, so a slow channel never slows a publish.

**Done when.** A test message reaches each of the three, a URL on another host is refused, and the
smoke script checks that a teammate who is not the owner cannot read or add a hook.

## W.5 An email digest

**Choices for the person**, in My links under **How I am told**: in the app only (the default), a
daily email, or an email each time the owner chooses to notify.

**Two ways to publish.** **Publish update** tells the app and the daily digest. **Publish and
notify** also sends an email at once to those who chose it, and posts to the link's channels. The
owner decides what is worth interrupting people for.

**The digest.**

- One email a day, at 09:00 in the person's time zone (taken from the browser when they choose
  email), listing each watched link that changed, with its summaries.
- No email on a day with no change.
- Sent by a Cloud Scheduler job calling a new `POST /tasks/digest` on the service, which only
  Scheduler's service account may call.

**What an email holds.** The same as a chat message (W.4): title, versions, who, notes, summaries, a
link. Never the diagram. The link opens Sruja; the diagram is still fetched only after sign-in.

**Sending.** A transactional email provider, called from Cloud Run. Google Cloud has no email
service of its own. Candidates: Postmark, Resend, SendGrid or Mailgun, or Firebase's Trigger Email
extension in front of any of them. See owner decision 4.

**What the owner must set up** (added to [sharing-deploy.md](../sharing-deploy.md) as a checklist):

1. An account with the chosen provider, and its API key in Secret Manager.
2. A sending address such as `notices@sruja.ai`, and SPF, DKIM and DMARC records for it, or the mail
   lands in spam.
3. The provider named in the privacy and security pages as a processor of watchers' email
   addresses and of the summaries. In Tanuh's healthcare and DPDP setting this needs the provider's
   data processing agreement on file.

**Rules every email meets.**

- A one-click unsubscribe, in the body and as the `List-Unsubscribe` and `List-Unsubscribe-Post`
  headers (RFC 8058), which large mail providers now require. It sets the person back to "in the app
  only", for every link.
- Bounces and complaints, reported by the provider's webhook, switch that person to "in the app
  only".
- Sent only to the verified email of a signed-in watcher, never to an address typed in.

**Done when.** The digest is tested with a fake provider: one email for two changed links, none for
a quiet day, none for someone who unsubscribed. A real send reaches a Gmail inbox, not spam, with
DKIM passing. The unsubscribe link works without signing in.

## Later, not in this proposal

- **Watch one service, not a whole diagram.** "Tell me when anything touching Payments changes",
  using the owner field of [spec 19](19-navigate-the-whole-system.md)'s N.5.
- **Editors besides the owner.** Today only the owner publishes. Letting named teammates publish
  needs roles, and is its own proposal.
- **Comments on team links that watchers are told about.** [15](15-comments.md) keeps comments in the
  file; on a team link they could live on the server and be part of the digest.
- **A notice when a link is about to expire**, to its owner.

## What the owner decides

1. **Approve the order** W.1 → W.5, and whether to stop after W.3 or W.4 and wait for testers to ask
   for email.
2. **Versions kept:** 20 per link. Agree, or another number?
3. **Notices:** only on **Publish and notify**, with every publish in the daily digest. Agree?
4. **Email provider**, if W.5 is approved. Postmark and Resend are the simplest for transactional
   mail; SendGrid and Mailgun are larger. Which, and who holds the account?
5. **Chat hosts:** Google Chat, Slack and Teams. Any others?

## Cost

- **Firestore:** one read for each `head` check (on opening a copy, and on focus, at most once a
  minute), one write per publish, one write per watch. Versions add storage only.
- **Cloud Scheduler:** one job, within the free tier.
- **Email:** the providers above send a few thousand emails a month free or for a few dollars.
- **Chat:** nothing.

## Pull requests, one change each

| # | Change |
| --- | --- |
| 1 | W.1 server: versions subcollection, `version` and `If-Match`, `409`, keep 20, TTL on versions |
| 2 | W.1 server: `GET /s/{id}/head` and `GET /s/{id}/versions`; smoke script |
| 3 | W.1 app: **Publish update** with a note for team links; the sheet's wording about the 90 days |
| 4 | W.1 app: `origin` on a copy, the newer-version bar, version history |
| 5 | W.2: `diffDesigns`, with tests |
| 6 | W.2: the summary at publish, stored and shown |
| 7 | W.3 server: watchers, checks of domain on watch and on notice |
| 8 | W.3 app: Watch, the Watching list, the count on My links |
| 9 | W.4: hooks, allowed hosts, test message, switching off after failures |
| 10 | W.5 server: preferences, digest task, provider behind an interface with a fake for tests |
| 11 | W.5: unsubscribe, bounce and complaint webhook |
| 12 | W.5 docs: the owner's checklist in sharing-deploy.md; privacy and security pages |

Each pull request runs `npm run check` (and the server's own tests in `server/`), updates
"Share links" in the [user guide](../guide.md#share-links), adds a dated row to [build-status.md](../build-status.md), and says
why in [decisions.md](../decisions.md).

## How we know it works

Add to the pilot measures in [the outside-testing page](../evaluation/outside-testing.md):

- **Team links published more than once.** If owners never publish an update, watching has nothing
  to say, and W.1's sheet needs rethinking before W.4 or W.5.
- **Watchers per team link**, beyond the owner.
- **Notices opened**: links followed from a chat message or an email, against notices sent.
- **Unsubscribes and hooks switched off.** More than one in ten means notices are noise.

The question behind all four: **did anyone learn of a change to a system they depend on from Sruja,
before it surprised them?** Ask it of every pilot team after two weeks.
