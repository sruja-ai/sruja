import { lensOf, type Lens } from './navLink.ts'
import type { Audience } from './linkAccess.ts'
import type { Landing } from './compare.ts'
import { KEY_AS_LINK, freshLinkText } from './shareCrypto.ts'
import { EDIT_HEADER, PROOF_HEADER, SHARE_ID, VERSION_HEADER, sharePath } from './shareProtocol.ts'
import { WAIT_ASK, WAIT_READ, WAIT_SEND, askShareServiceFor, readRefusal, shareServiceAddress } from './shareRequest.ts'
import type { Refusal, Reply } from './shareRequest.ts'

export { shareFetchIs, shareRefusalReason, shareServiceIs, sharingOn } from './shareRequest.ts'
export type { Refusal, Reply } from './shareRequest.ts'

/*
 * The app's side of sharing: the shape of a link and the calls to the share service. A link carries
 * the share's name and its key after the # of the page address; the browser never sends the # to a
 * server, so the key stays local. The service address is set per build; without one, no link is
 * offered.
 */

export type SharedLink = { id: string; key: string }

/** A new name for a share: twelve bytes that no other share will have. */
export const newShareId = (): string => freshLinkText(12)

/** A new word for a share: thirty-two bytes, kept in this browser and sent only to the service. */
export const newShareWord = (): string => freshLinkText(32)

/**
 * Builds the link for a share: this page with the share name (and key, unless team) after the #.
 * Anything that followed the # before is replaced.
 */
export function linkTo(page: string, share: { id: string; key: string | null }): string {
  const { origin, pathname, search } = new URL(page)
  // Where this browser stands in its own diagrams is nobody else's business: the local route comes
  // out, and only what the page carried besides it stays.
  const rest = new URLSearchParams(search)
  rest.delete('system')
  rest.delete('diagram')
  rest.delete('lens')
  rest.delete('overview')
  const kept = rest.toString()
  const where = `${origin}${pathname}${kept ? `?${kept}` : ''}`
  return share.key ? `${where}#s=${share.id}&k=${share.key}` : `${where}#s=${share.id}`
}

/**
 * Builds a deep link that opens the system at one diagram with one block chosen (spec 19, N.2b):
 * the share's link with `&d=<diagram>&b=<block>` appended in the #. Returns null for a diagram kept
 * only in this browser, which no one else can open.
 */
export function linkToHere(page: string, share: { id: string; key: string | null } | null, at: { diagram: string; block?: string; system?: string; lens?: Lens }): string | null {
  if (!share) return null
  const base = linkTo(page, share)
  const extra = [
    at.system ? `sys=${encodeURIComponent(at.system)}` : '',
    `d=${encodeURIComponent(at.diagram)}`,
    at.block ? `b=${encodeURIComponent(at.block)}` : '',
    at.lens ? `lens=${at.lens}` : '',
  ]
    .filter(Boolean)
    .join('&')
  return `${base}&${extra}`
}

/** What a page's address names after its #: sealed (`key` set) or team (`key` null). */
export type OpenedLink = SharedLink | { id: string; key: null }

/** The share a page's address names after its #, or null where it names none or one that is not whole. */
export function sharedLinkIn(hash: string): OpenedLink | null {
  const asked = new URLSearchParams(hash.replace(/^#/, ''))
  const id = asked.get('s')
  const key = asked.get('k')
  if (!id || !SHARE_ID.test(id)) return null
  // A team link is `#s=<id>` with no `k`.
  if (key === null || key === '') return { id, key: null }
  return KEY_AS_LINK.test(key) ? { id, key } : null
}

/** The diagram and block a share link asks for after its key: `&d=` and `&b=` in the `#`. */
export function linkTargetIn(hash: string): { diagram: string; block?: string; system?: string; lens?: Lens } | null {
  const asked = new URLSearchParams(hash.replace(/^#/, ''))
  const diagram = asked.get('d')
  if (!diagram) return null
  const block = asked.get('b')
  const system = asked.get('sys') ?? undefined
  const lens = lensOf(asked.get('lens'))
  return { diagram, ...(lens ? { lens } : {}), ...(block ? { block } : {}), ...(system ? { system } : {}) }
}

/** The system a link names, so the recipient lands in the system the diagram belongs to. Nothing when it names none. */
export function systemInLink(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, '')).get('sys')
}

export type ShareConfig = {
  personalTeams?: true
  /** The key of the check the service wants proof of a person from, or null where it asks for none. */
  turnstile: string | null
  maxBytes: number
  days: number
}

/** Fetches the service's requirements: whether a proof is required, the size cap and the link lifetimes. */
export async function askShareService(): Promise<Reply<ShareConfig>> {
  const response = await askShareServiceFor('/config', { method: 'GET' }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const said = (await response.json().catch(() => null)) as Partial<ShareConfig> | null
  if (!said || typeof said.maxBytes !== 'number' || typeof said.days !== 'number') return { ok: false, reason: 'bad-answer' }
  return { ok: true, value: { turnstile: typeof said.turnstile === 'string' ? said.turnstile : null, maxBytes: said.maxBytes, days: said.days, ...(said.personalTeams === true ? { personalTeams: true } : {}) } }
}

/** Fetches the encrypted bytes kept under a share name. */
export async function fetchShare(id: string): Promise<Reply<Uint8Array<ArrayBuffer>>> {
  const response = await askShareServiceFor(sharePath(id), { method: 'GET' }, WAIT_READ)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  return { ok: true, value: new Uint8Array(await response.arrayBuffer()) }
}

/** Puts encrypted bytes under a share name, authorized by its edit word; `proof` is the service's proof-of-person answer, when required. */
export async function sendShare(share: { id: string; bytes: Uint8Array<ArrayBuffer>; word: string }, proof: string | null): Promise<Reply<{ expiresAt: string }>> {
  const response = await askShareServiceFor(
    sharePath(share.id),
    { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', [EDIT_HEADER]: share.word, ...(proof ? { [PROOF_HEADER]: proof } : {}) }, body: share.bytes },
    WAIT_SEND,
  )
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const said = (await response.json().catch(() => null)) as { expiresAt?: unknown } | null
  return typeof said?.expiresAt === 'string' ? { ok: true, value: { expiresAt: said.expiresAt } } : { ok: false, reason: 'bad-answer' }
}

/** Ends a share, authorized by its edit word. */
export async function endShare(id: string, word: string): Promise<Reply<undefined>> {
  const response = await askShareServiceFor(sharePath(id), { method: 'DELETE', headers: { [EDIT_HEADER]: word } }, WAIT_READ)
  if (typeof response === 'string') return { ok: false, reason: response }
  // Gone is what was wanted, so a share that is not there is as good as one taken away now.
  if (response.status === 404) return { ok: true, value: undefined }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await readRefusal(response) }
}

/** The team mode: the link is stored so signed-in teammates can open it, and the server can read it. */
export type TeamShare = {
  title: string
  days?: 30 | 90 | 365
  diagram: unknown
}

export type TeamLink = { id: string; expiresAt: string; mode: 'team'; title: string }

/** Reads a `{ diagram, block? }` landing from an untrusted reply, dropping anything malformed. */
function readLanding(raw: unknown): Landing | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined
  const { diagram, block } = raw as { diagram?: unknown; block?: unknown }
  if (typeof diagram !== 'string' || diagram === '') return undefined
  if (block === undefined) return { diagram }
  if (typeof block !== 'string' || block === '') return undefined
  return { diagram, block }
}

/**
 * Puts or replaces a team share: every publish is a version. `lastSeen` is the version this page last saw; where it
 * has seen none (a first make) it is null and no version is named. A publish that says an older one is refused with
 * `version` rather than silently lost. An update also names the audience the person was shown, where it is known, and is
 * refused with `audience` when the link is for other people by now. Needs a fresh Google sign-in and a Firebase ID token.
 */
export async function sendTeamShare(
  id: string,
  share: TeamShare & { audience?: Audience | 'personal'; expectedAudience?: Audience; note: string; summary: string; lastSeen: number | null; landing?: Landing },
  idToken: string,
): Promise<Reply<TeamLink & { version?: number; publishedAt?: string }> | { ok: false; reason: 'publish-access' }> {
  const response = await askShareServiceFor(
    sharePath(id),
    {
      method: 'PUT',
      // The last-seen version rides in If-Match, not the body: it guards the publish, it is not part of the diagram.
      headers: {
        Authorization: `Bearer ${idToken}`,
        'Content-Type': 'application/json',
        ...(share.lastSeen !== null ? { [VERSION_HEADER]: String(share.lastSeen) } : {}),
      },
      body: JSON.stringify({
        // On an update this is what the publisher was shown, not a change. An older service refuses it there.
        audience: share.lastSeen === null ? share.audience : share.expectedAudience,
        title: share.title,
        days: share.days,
        diagram: share.diagram,
        note: share.note,
        summary: share.summary,
        ...(share.landing !== undefined ? { landing: share.landing } : {}),
      }),
    },
    WAIT_SEND,
  )
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) {
    const reason = await readRefusal(response)
    // Expired or missing sign-in is 401. A 403 with one of these codes means that this account may not publish, or that a first publish was cancelled.
    if (response.status === 403 && (reason === 'word' || reason === 'restricted')) return { ok: false, reason: 'publish-access' }
    if (response.status === 400 && reason === 'word' && share.lastSeen !== null) return { ok: false, reason: 'bad-answer' }
    return { ok: false, reason }
  }
  const said = (await response.json().catch(() => null)) as Partial<TeamLink & { version?: number; publishedAt?: string }> | null
  return said?.id ? { ok: true, value: said as TeamLink & { version?: number; publishedAt?: string } } : { ok: false, reason: 'bad-answer' }
}

/** Fetches a team share. The answer carries the latest published version, so a copy knows how far behind it is. */
export async function fetchTeamShare(id: string, idToken: string, portfolio = false): Promise<Reply<{ diagram: unknown; linkMadeAt?: string; expiresAt: string; title: string; version?: number }>> {
  const response = await askShareServiceFor(sharePath(id) + (portfolio ? '?view=portfolio' : ''), { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_READ)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const said = (await response.json().catch(() => null)) as { linkMadeAt?: unknown; diagram?: unknown; expiresAt?: string; title?: string; version?: unknown } | null
  return said && typeof said.expiresAt === 'string'
    ? {
        ok: true,
        value: {
          diagram: said.diagram ?? null,
          ...(portfolio && typeof said.linkMadeAt === 'string' ? { linkMadeAt: said.linkMadeAt } : {}),
          expiresAt: said.expiresAt,
          title: said.title ?? '',
          ...(typeof said.version === 'number' ? { version: said.version } : {}),
        },
      }
    : { ok: false, reason: 'bad-answer' }
}

export async function endTeamShare(id: string, idToken: string): Promise<Reply<undefined>> {
  const response = await askShareServiceFor(sharePath(id), { method: 'DELETE', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_READ)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (response.status === 404) return { ok: true, value: undefined }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await readRefusal(response), status: response.status }
}

/** The head of a team link: the newest version's number, when it was published, and the note it went out with. */
export type TeamHead = { version: number; publishedAt: string; note: string; landing?: Landing }

/** Asks how far a team link has come, without carrying its diagram. */
export async function fetchTeamHead(id: string, idToken: string): Promise<Reply<TeamHead>> {
  const response = await askShareServiceFor(`${sharePath(id)}/head`, { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const said = (await response.json().catch(() => null)) as Partial<TeamHead> | null
  if (!said || typeof said.version !== 'number' || typeof said.publishedAt !== 'string') return { ok: false, reason: 'bad-answer' }
  const landing = readLanding(said.landing)
  return { ok: true, value: { version: said.version, publishedAt: said.publishedAt, note: said.note ?? '', ...(landing !== undefined ? { landing } : {}) } }
}

/** One row of a team link's history: who published it, when, and what changed, as it was said at the publish. */
export type TeamVersionInfo = { n: number; publishedAt: string; publishedBy: string; note: string; summary: string; landing?: Landing }

/** The publish history of a team link, oldest first — version 1 at the head. List fields, never a diagram body. */
export async function fetchTeamVersions(id: string, idToken: string): Promise<Reply<TeamVersionInfo[]>> {
  const response = await askShareServiceFor(`${sharePath(id)}/versions`, { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const body = (await response.json().catch(() => null)) as { versions?: TeamVersionInfo[] } | null
  if (!Array.isArray(body?.versions)) return { ok: false, reason: 'bad-answer' }
  return {
    ok: true,
    value: body.versions.map((entry) => {
      const { landing: rawLanding, ...rest } = entry
      const landing = readLanding(rawLanding)
      return landing !== undefined ? { ...rest, landing } : rest
    }),
  }
}

/** Opens one version of a team link as it was, diagram and all. */
export async function fetchTeamVersion(
  id: string,
  n: number,
  idToken: string,
): Promise<Reply<{ diagram: unknown; note: string; publishedAt: string; publishedBy: string; summary: string; landing?: Landing }>> {
  const response = await askShareServiceFor(`${sharePath(id)}/versions/${n}`, { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_READ)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const said = (await response.json().catch(() => null)) as { diagram?: unknown; note?: string; publishedAt?: string; publishedBy?: string; summary?: string; landing?: unknown } | null
  if (!said || typeof said.publishedAt !== 'string' || typeof said.publishedBy !== 'string') return { ok: false, reason: 'bad-answer' }
  const landing = readLanding(said.landing)
  return {
    ok: true,
    value: {
      diagram: said.diagram ?? null,
      note: said.note ?? '',
      publishedAt: said.publishedAt,
      publishedBy: said.publishedBy,
      summary: said.summary ?? '',
      ...(landing !== undefined ? { landing } : {}),
    },
  }
}

/** Starts watching a team link, so its publishes are listed for this person until they stop. */
export async function watchTeam(id: string, idToken: string): Promise<Reply<undefined>> {
  const response = await askShareServiceFor(`${sharePath(id)}/watch`, { method: 'PUT', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await readRefusal(response) }
}

/** Stops watching a team link. */
export async function unwatchTeam(id: string, idToken: string): Promise<Reply<undefined>> {
  const response = await askShareServiceFor(`${sharePath(id)}/watch`, { method: 'DELETE', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await readRefusal(response) }
}

/** One team link this person watches: how far it has come, how far they have seen, and what changed in the version they have not. */
export type Watching = { id: string; title: string; latestVersion: number; lastSeenVersion: number; note?: string; summary: string; publishedAt: string; landing?: Landing }

/** The team links this person watches, newest publish first. */
export async function listWatching(idToken: string): Promise<Reply<Watching[]>> {
  const response = await askShareServiceFor('/me/watching', { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const body = (await response.json().catch(() => null)) as { watching?: Watching[] } | null
  if (!Array.isArray(body?.watching)) return { ok: false, reason: 'bad-answer' }
  return {
    ok: true,
    value: body.watching.map((entry) => {
      const { landing: rawLanding, ...rest } = entry
      const landing = readLanding(rawLanding)
      return landing !== undefined ? { ...rest, landing } : rest
    }),
  }
}

/** One channel a team link is told on: where, in its last four characters only, and how it has been doing. */
export type TeamHook = { n: number; host: string; last4: string; failures: number; disabled: boolean }

/** Tells a team link on one more channel, given its webhook url. The url is kept by the service alone. */
export async function addTeamHook(id: string, url: string, idToken: string): Promise<Reply<TeamHook>> {
  const response = await askShareServiceFor(
    `${sharePath(id)}/hooks`,
    { method: 'PUT', headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) },
    WAIT_ASK,
  )
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const said = (await response.json().catch(() => null)) as Partial<TeamHook> | null
  if (!said || typeof said.n !== 'number' || typeof said.host !== 'string' || typeof said.last4 !== 'string') return { ok: false, reason: 'bad-answer' }
  // A channel just added is on, with nothing yet counted against it.
  return { ok: true, value: { n: said.n, host: said.host, last4: said.last4, failures: typeof said.failures === 'number' ? said.failures : 0, disabled: said.disabled === true } }
}

/** The channels a team link is told on, in the order they were added. Never their urls. */
export async function listTeamHooks(id: string, idToken: string): Promise<Reply<TeamHook[]>> {
  const response = await askShareServiceFor(`${sharePath(id)}/hooks`, { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const body = (await response.json().catch(() => null)) as { hooks?: TeamHook[] } | null
  return Array.isArray(body?.hooks) ? { ok: true, value: body.hooks } : { ok: false, reason: 'bad-answer' }
}

/** Takes one channel away. */
export async function removeTeamHook(id: string, n: number, idToken: string): Promise<Reply<undefined>> {
  const response = await askShareServiceFor(`${sharePath(id)}/hooks/${n}`, { method: 'DELETE', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await readRefusal(response) }
}

/** Sends a test message to one channel, so its url can be tried without a publish. */
export async function testTeamHook(id: string, n: number, idToken: string): Promise<Reply<undefined>> {
  const response = await askShareServiceFor(`${sharePath(id)}/hooks/${n}`, { method: 'POST', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const said = (await response.json().catch(() => null)) as { sent?: unknown } | null
  return said?.sent === true ? { ok: true, value: undefined } : { ok: false, reason: 'bad-answer' }
}

/** Copies the Google `hd` claim onto this Firebase user. The app must refresh its ID token after this. */
export async function startShareSession(idToken: string, googleIdToken: string): Promise<Reply<{ uid: string; hd: string | null }>> {
  const response = await fetch(`${shareServiceAddress()}/me/session`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ googleIdToken }),
  }).catch(() => null)
  if (!response) return { ok: false, reason: 'no-answer' }
  const body = (await response.json().catch(() => null)) as { uid?: string; hd?: string | null; error?: Refusal } | null
  if (!response.ok || !body?.uid) return { ok: false, reason: body?.error ?? 'bad-answer' }
  return { ok: true, value: { uid: body.uid, hd: body.hd ?? null } }
}


export type MyShare = { id: string; title: string; mode: 'link' | 'team'; expiresAt: string; updatedAt: string }

/** The shares this Firebase user made, on any device. Live ones only; list fields, never a diagram body. */
export async function listMyShares(idToken: string): Promise<Reply<MyShare[]>> {
  const response = await askShareServiceFor('/me/shares', { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const body = (await response.json().catch(() => null)) as { shares?: MyShare[] } | null
  return Array.isArray(body?.shares) ? { ok: true, value: body.shares } : { ok: false, reason: 'bad-answer' }
}


/** Stops an owned share by Firebase identity, without its word. */
export async function endOwnedShare(id: string, idToken: string): Promise<Reply<undefined>> {
  const response = await askShareServiceFor(sharePath(id), { method: 'DELETE', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_READ)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (response.status === 404) return { ok: true, value: undefined }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await readRefusal(response) }
}
