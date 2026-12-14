# 18. Accounts and team-only sharing

Proposed on 14 December 2026. Nothing here is built until the owner approves this page. Phase 1 —
the same share service on Google Cloud — is in
[`docs/superpowers/plans/2026-12-14-sharing-on-gcp.md`](../superpowers/plans/2026-12-14-sharing-on-gcp.md).
This page settles the questions that plan sets out, so Phase 2 can be planned as its own document in
the same format.

From the owner's decision of 14 December: grow sharing into account-based links, "my links" on every
device, and team-only links, on the same platform (Firebase on Google Cloud).

## What there is now

- A share is sealed in the browser. The key is in the link after its `#`. The service keeps sealed
  bytes and cannot read them. The word that lets a share be replaced or stopped is kept only in this
  browser, under `sruja:shares`.
- There are no accounts. A link works for a year from the last time its share was made. Who made it
  is not known to the service.
- Google sign-in exists for **Google Drive only** (`src/io/files/googleAuth.ts`): one narrow scope
  (`drive.file`), tokens kept in memory and not stored, used to open and save diagram files.

## Decisions

### 1. Sign-in: Firebase Auth, beside Drive's Google sign-in (not one flow)

**Decision.** Firebase Auth with Google sign-in is **separate** from the Drive token client. They
stay two different things:

| | Drive | Sharing |
| --- | --- | --- |
| Why | Open and save a diagram file | Own a link, see "my links", open a team link |
| How | Google Identity Services token for `drive.file` | Firebase Auth (Google provider) |
| What the app keeps | Access token in memory only | Firebase user (uid, email) in memory; no refresh token in `localStorage` |
| Server | None (the browser talks to Drive) | Cloud Run verifies Firebase ID tokens (`firebase-admin`) |

**Why not one sign-in.** Drive needs a short-lived `drive.file` token and nothing else. Sharing needs
an identity the server can check (a Firebase ID token). Mixing them would mean either storing a Drive
refresh token (which [`docs/decisions.md`](../decisions.md) says we do not do) or sending a Drive
access token to our server where it is not needed. Two clicks for two different jobs is honest.

**"No tokens stored" stays true.** The Drive access token remains in memory only. Firebase keeps its
own session in IndexedDB via the Firebase SDK — that is the platform's session, not a Google API
token we hold. The decisions page will say so in the same breath as the Drive rule.

**Workspace domain.** For a team-only link, membership is a Google Workspace domain (e.g.
`example.com`) or a Google Group. The first release accepts a **domain** only; groups come later.

### 2. Two kinds of link

| | Anyone with the link | Only my team |
| --- | --- | --- |
| Today | Yes — encrypted `#s=&k=` | No |
| Sealed in the browser | Yes | **No** (the server stores readable JSON) |
| Who can open | Anyone who has the link | Someone signed in to an allowed domain |
| Who can change / stop | Whoever has the word (or the signed-in owner) | The signed-in owner |
| Server can read it | No | **Yes** |
| Later: comments, search, review | No | Yes |

**Decision.** Both kinds live under the same path shape, but the server treats them differently:

- **Anyone with the link** stays exactly as it is today: sealed bytes, word digest, `#s=<id>&k=<key>`.
  Signing in only adds ownership (so "my links" works). The key is still only in the link.
- **Only my team** is a **readable** share: the server stores the diagram JSON (and its linked
  diagrams) in Firestore `shares/{id}`, no key in the link. Opening it requires a Firebase ID token
  whose email's domain is in the share's allow-list. The link is `#s=<id>` only (no `k=`).

The UI always says which kind is being made, with one sentence:

> **Anyone with the link** — encrypted before it leaves this browser. We cannot read it.
> **Only my team** — stored so signed-in teammates can open it. We can read it.

### 3. My links

**Decision.** Firestore `shares/{id}`:

```json
{
  "ownerUid": "…",
  "mode": "link" | "team",
  "title": "Checkout — v3",
  "teamDomains": ["example.com"],
  "createdAt": "…",
  "updatedAt": "…",
  "expiresAt": "…",
  "wordDigest": "…"
}
```

- Shown as **My links** once signed in, on every device.
- Anonymous shares (no sign-in) stay as they are: only this browser keeps the note under
  `sruja:shares`.
- For a signed-in owner, the Firebase ID token replaces the word for replace/stop. The word digest
  can still be used by someone who only has the link and the word (today's behaviour).
- The list is names, titles, times and modes — never the sealed bytes or the team JSON.

### 4. Server checks

**Decision.**

- Cloud Run verifies Firebase ID tokens with `firebase-admin` on every owner and team action.
- Firestore security rules **deny all direct client writes**. Only the Cloud Run service account
  writes. The app never talks to Firestore from the browser.
- Team-open: `GET /s/{id}` with `Authorization: Bearer <Firebase ID token>`; the server checks the
  share's `mode` and domain against the token's `email` / `hd`. Without a token, a team share answers
  401 `word` (the same error word as a wrong edit word, so the link does not leak that it exists).
- Anonymous links keep every protection from
  [`docs/security/share-links.md`](../security/share-links.md).

### 5. Bot check: keep Turnstile

**Decision.** Keep **Cloudflare Turnstile**. Do not also run Firebase App Check.

**Why.** Turnstile is already built and reviewed, works from the page, and is not tied to Firebase
App Check's reCAPTCHA Enterprise flow. App Check would replace it, not sit beside it; switching later
is one function in the service. Running both would ask a person twice for no gain.

### 6. Expiry and deletion

| | Anyone with the link | Only my team |
| --- | --- | --- |
| Life | A year from the last make/replace (`SHARE_DAYS`) | The same, unless set shorter on the link |
| Delete account | Signed-in ownership goes; anonymous shares stay until they expire (as today) | Owner's team shares are deleted with the account |
| Stop a link | Word or owner token | Owner token only |
| Bucket / store | Lifecycle deletes sealed objects after the year | Firestore doc deleted on stop/expiry; no sealed bytes |

**Decision.** Deleting an account deletes team shares and drops ownership from anonymous ones. A
warning in the delete dialog says so in plain words. Team links expire like anonymous ones unless the
owner picks a shorter life at make time (30 / 90 / 365 days).

### 7. Privacy wording

Today the app promises a diagram stays in the browser and the server cannot read a shared copy. Team
mode breaks the second promise **for those links only**.

**Decision.** Where the link is made, one sentence per mode (see §2). In
[`docs/security/share-links.md`](../security/share-links.md), a new section **Team links** says what
the server can read and what it cannot. The app's privacy line in **Share** becomes:

> Diagrams stay in this browser. A link that anyone can open is sealed before it is sent — we cannot
> read it. A team link is stored so signed-in teammates can open it — we can read that one.

No change to what is said for anonymous links.

## What is not in this step

- Google Group membership (domain only).
- Comments and server-side review on team links (those come after this, and need this first).
- Search across my links.
- Sharing to a specific person by email (only domain-wide team links).
- Mobile apps.

## What Phase 2 must build (for the plan that follows)

1. Firebase project + Auth (Google provider) beside the existing GCP project; `firebase-admin` in
   `server/`.
2. `POST /s/{id}` team mode, `GET` with ID token, owner list `GET /me/shares`.
3. App: sign-in control, mode choice in Share, My links panel, team-open flow without a `k=`.
4. Firestore `shares/{id}` + security rules (deny all from clients).
5. Privacy wording in Share and in the security page.
6. Smoke script extended: team 401 without token, 200 with an allowed-domain token, 403 with another.

## Owner decisions still needed

1. Which Google Workspace domain(s) count as "my team"? (One string is enough to start.)
2. Is a year the right life for a team link, or should it default shorter (e.g. 90 days)?
3. Confirm: Firebase Auth beside Drive's Google sign-in, and Turnstile stays as the bot check.
