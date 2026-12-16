import type { Landing } from './compare.ts'
import { KEY_AS_LINK, freshLinkText } from './shareCrypto.ts'
import { EDIT_HEADER, PROOF_HEADER, SHARE_ID, VERSION_HEADER, onThisMachine, sharePath } from './shareProtocol.ts'

/*
 * The app's side of sharing: the shape of a link and the calls to the share service. A link carries
 * the share's name and its key after the # of the page address; the browser never sends the # to a
 * server, so the key stays local. The service address is set per build; without one, no link is
 * offered.
 */

export type SharedLink = { id: string; key: string }

/** A service's address as it is asked: with nothing after its last slash, which each path brings itself. */
const tidy = (at: string): string => at.trim().replace(/\/+$/, '')

/** The share service this build talks to, or nothing where none is set up. */
const BUILT_SERVICE = tidy((import.meta.env.VITE_SHARE_SERVICE as string | undefined) ?? '')

let service: string = BUILT_SERVICE

/** Names the share service the app talks to. A test sets its own; with null, the one this build was given. */
export function shareServiceIs(at: string | null): void {
  service = tidy(at ?? BUILT_SERVICE)
}

/**
 * Whether links can be made and opened here: a service is configured at an address the edit word can
 * be sent to, and this page can encrypt. Over plain HTTP the edit word would be readable in transit,
 * so plain HTTP is allowed only when the service runs on this machine.
 */
export function sharingOn(at: string = service): boolean {
  if (at === '' || typeof globalThis.crypto?.subtle === 'undefined') return false
  try {
    const { protocol } = new URL(at)
    return protocol === 'https:' || (protocol === 'http:' && onThisMachine(at))
  } catch {
    return false
  }
}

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
  const kept = rest.toString()
  const where = `${origin}${pathname}${kept ? `?${kept}` : ''}`
  return share.key ? `${where}#s=${share.id}&k=${share.key}` : `${where}#s=${share.id}`
}

/**
 * Builds a deep link that opens the system at one diagram with one block chosen (spec 19, N.2b):
 * the share's link with `&d=<diagram>&b=<block>` appended in the #. Returns null for a diagram kept
 * only in this browser, which no one else can open.
 */
export function linkToHere(page: string, share: { id: string; key: string | null } | null, at: { diagram: string; block?: string; system?: string }): string | null {
  if (!share) return null
  const base = linkTo(page, share)
  const extra = [
    at.system ? `sys=${encodeURIComponent(at.system)}` : '',
    `d=${encodeURIComponent(at.diagram)}`,
    at.block ? `b=${encodeURIComponent(at.block)}` : '',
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
export function linkTargetIn(hash: string): { diagram: string; block?: string; system?: string } | null {
  const asked = new URLSearchParams(hash.replace(/^#/, ''))
  const diagram = asked.get('d')
  if (!diagram) return null
  const block = asked.get('b')
  const system = asked.get('sys') ?? undefined
  return { diagram, ...(block ? { block } : {}), ...(system ? { system } : {}) }
}

/** The system a link names, so the recipient lands in the system the diagram belongs to. Nothing when it names none. */
export function systemInLink(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, '')).get('sys')
}

/** How the service says it kept or gave nothing. With `no-answer` nothing did; with `bad-answer` something did that will not read. */
export type Refusal = 'name' | 'word' | 'origin' | 'proof' | 'setup' | 'size' | 'often' | 'none' | 'empty' | 'shape' | 'team' | 'version' | 'hook' | 'hooks' | 'unknown' | 'no-answer' | 'bad-answer'

const REFUSALS: readonly Refusal[] = ['name', 'word', 'origin', 'proof', 'setup', 'size', 'often', 'none', 'empty', 'shape', 'team', 'version', 'hook', 'hooks', 'unknown']

export type Reply<T> = { ok: true; value: T } | { ok: false; reason: Refusal }

/**
 * The message for a refused service call, or one that could not be made, by what was being attempted (make, open, stop,
 * publish). States what happened and what to do next, in words for the person who sees it.
 */
export function shareRefusalReason(reason: Refusal, about: 'link' | 'open' | 'stop' | 'publish'): string {
  if (reason === 'team') return 'This team link is for one Workspace. Sign in with that account to open it.'
  // A beaten publish and channel trouble say their one thing wherever they are met.
  if (reason === 'version') return 'Someone published a newer version just now. Reload the latest, then publish again.'
  if (reason === 'hook') return 'The channel did not take the message. Check the webhook URL, or make a new one.'
  if (reason === 'hooks') return 'A link can have at most three channels.'
  if (reason === 'word' && about === 'open') return 'Your sign-in is too old for this team link. Sign in again to open it.'
  switch (reason) {
    case 'none':
      return about === 'open' ? 'This link opens nothing. The share may have run out, or been stopped.' : 'There was no share left to take away.'
    case 'no-answer':
      return about === 'open' ? 'The share service did not answer. Try the link again in a moment.' : `The share service did not answer. ${about === 'link' ? 'Nothing was sent' : 'The link may still work'}.`
    case 'proof':
      return 'The check that a person asked did not hold. Try once more.'
    case 'often':
      return 'Many links have been made from this address in a minute. Wait a moment, then try again.'
    case 'size':
      return 'This diagram is larger than a link can hold. Download it and send the file instead.'
    case 'shape':
      return 'What was sent was not a sealed diagram. Nothing was kept.'
    case 'word':
      return about === 'stop' ? 'The share service would not take this one away.' : 'This link can no longer be changed from here. Stop it and make a new one.'
    case 'setup':
      return 'The share service is not set up completely. Whoever runs it needs to look at it.'
    case 'origin':
      return 'This page is not one the share service takes from.'
    default:
      return `The share service answered in a way this app cannot read. ${about === 'link' ? 'Nothing was kept' : 'Try again in a moment'}.`
  }
}

export type ShareConfig = {
  /** The key of the check the service wants proof of a person from, or null where it asks for none. */
  turnstile: string | null
  maxBytes: number
  days: number
}

let fetcher: typeof fetch = (input, init) => globalThis.fetch(input, init)

/** Sets the fetch line the app asks the share service through; tests stand one in. */
export function shareFetchIs(replacement: typeof fetch): void {
  fetcher = replacement
}

// How long to wait for each kind of answer before giving up, in milliseconds. A put carries the most and waits longest.
const WAIT_ASK = 10_000
const WAIT_READ = 20_000
const WAIT_SEND = 60_000

async function ask(path: string, init: RequestInit, wait: number): Promise<Response | Refusal> {
  if (service === '') return 'no-answer'
  // AbortSignal.timeout landed in Safari 17.4; an AbortController with a timer works in every Safari version.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), wait)
  try {
    return await fetcher(`${service}${path}`, { ...init, signal: controller.signal })
  } catch {
    return 'no-answer'
  } finally {
    clearTimeout(timer)
  }
}

/** One of the refusal reasons the service is known to give. */
async function refusal(response: Response): Promise<Refusal> {
  const said = (await response.json().catch(() => null)) as { error?: unknown } | null
  return REFUSALS.find((reason) => said?.error === reason) ?? 'bad-answer'
}

/** Fetches the service's requirements: whether a proof is required, the size cap and the link lifetimes. */
export async function askShareService(): Promise<Reply<ShareConfig>> {
  const response = await ask('/config', { method: 'GET' }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await refusal(response) }
  const said = (await response.json().catch(() => null)) as Partial<ShareConfig> | null
  if (!said || typeof said.maxBytes !== 'number' || typeof said.days !== 'number') return { ok: false, reason: 'bad-answer' }
  return { ok: true, value: { turnstile: typeof said.turnstile === 'string' ? said.turnstile : null, maxBytes: said.maxBytes, days: said.days } }
}

/** Fetches the encrypted bytes kept under a share name. */
export async function fetchShare(id: string): Promise<Reply<Uint8Array<ArrayBuffer>>> {
  const response = await ask(sharePath(id), { method: 'GET' }, WAIT_READ)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await refusal(response) }
  return { ok: true, value: new Uint8Array(await response.arrayBuffer()) }
}

/** Puts encrypted bytes under a share name, authorized by its edit word; `proof` is the service's proof-of-person answer, when required. */
export async function sendShare(share: { id: string; bytes: Uint8Array<ArrayBuffer>; word: string }, proof: string | null): Promise<Reply<{ expiresAt: string }>> {
  const response = await ask(
    sharePath(share.id),
    { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream', [EDIT_HEADER]: share.word, ...(proof ? { [PROOF_HEADER]: proof } : {}) }, body: share.bytes },
    WAIT_SEND,
  )
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await refusal(response) }
  const said = (await response.json().catch(() => null)) as { expiresAt?: unknown } | null
  return typeof said?.expiresAt === 'string' ? { ok: true, value: { expiresAt: said.expiresAt } } : { ok: false, reason: 'bad-answer' }
}

/** Ends a share, authorized by its edit word. */
export async function endShare(id: string, word: string): Promise<Reply<undefined>> {
  const response = await ask(sharePath(id), { method: 'DELETE', headers: { [EDIT_HEADER]: word } }, WAIT_READ)
  if (typeof response === 'string') return { ok: false, reason: response }
  // Gone is what was wanted, so a share that is not there is as good as one taken away now.
  if (response.status === 404) return { ok: true, value: undefined }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await refusal(response) }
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
 * `version` rather than silently lost. Needs a fresh Google sign-in and a Firebase ID token.
 */
export async function sendTeamShare(
  id: string,
  share: TeamShare & { note: string; summary: string; lastSeen: number | null; landing?: Landing },
  idToken: string,
): Promise<Reply<TeamLink & { version?: number; publishedAt?: string }>> {
  const response = await ask(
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
  if (!response.ok) return { ok: false, reason: await refusal(response) }
  const said = (await response.json().catch(() => null)) as Partial<TeamLink & { version?: number; publishedAt?: string }> | null
  return said?.id ? { ok: true, value: said as TeamLink & { version?: number; publishedAt?: string } } : { ok: false, reason: 'bad-answer' }
}

/** Fetches a team share. The answer carries the latest published version, so a copy knows how far behind it is. */
export async function fetchTeamShare(id: string, idToken: string): Promise<Reply<{ diagram: unknown; expiresAt: string; title: string; version?: number }>> {
  const response = await ask(sharePath(id), { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_READ)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await refusal(response) }
  const said = (await response.json().catch(() => null)) as { diagram?: unknown; expiresAt?: string; title?: string; version?: unknown } | null
  return said && typeof said.expiresAt === 'string'
    ? {
        ok: true,
        value: {
          diagram: said.diagram ?? null,
          expiresAt: said.expiresAt,
          title: said.title ?? '',
          ...(typeof said.version === 'number' ? { version: said.version } : {}),
        },
      }
    : { ok: false, reason: 'bad-answer' }
}

export async function endTeamShare(id: string, idToken: string): Promise<Reply<undefined>> {
  const response = await ask(sharePath(id), { method: 'DELETE', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_READ)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (response.status === 404) return { ok: true, value: undefined }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await refusal(response) }
}

/** The head of a team link: the newest version's number, when it was published, and the note it went out with. */
export type TeamHead = { version: number; publishedAt: string; note: string; landing?: Landing }

/** Asks how far a team link has come, without carrying its diagram. */
export async function fetchTeamHead(id: string, idToken: string): Promise<Reply<TeamHead>> {
  const response = await ask(`${sharePath(id)}/head`, { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await refusal(response) }
  const said = (await response.json().catch(() => null)) as Partial<TeamHead> | null
  if (!said || typeof said.version !== 'number' || typeof said.publishedAt !== 'string') return { ok: false, reason: 'bad-answer' }
  const landing = readLanding(said.landing)
  return { ok: true, value: { version: said.version, publishedAt: said.publishedAt, note: said.note ?? '', ...(landing !== undefined ? { landing } : {}) } }
}

/** One row of a team link's history: who published it, when, and what changed, as it was said at the publish. */
export type TeamVersionInfo = { n: number; publishedAt: string; publishedBy: string; note: string; summary: string; landing?: Landing }

/** The publish history of a team link, oldest first — version 1 at the head. List fields, never a diagram body. */
export async function fetchTeamVersions(id: string, idToken: string): Promise<Reply<TeamVersionInfo[]>> {
  const response = await ask(`${sharePath(id)}/versions`, { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await refusal(response) }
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
  const response = await ask(`${sharePath(id)}/versions/${n}`, { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_READ)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await refusal(response) }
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
  const response = await ask(`${sharePath(id)}/watch`, { method: 'PUT', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await refusal(response) }
}

/** Stops watching a team link. */
export async function unwatchTeam(id: string, idToken: string): Promise<Reply<undefined>> {
  const response = await ask(`${sharePath(id)}/watch`, { method: 'DELETE', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await refusal(response) }
}

/** One team link this person watches: how far it has come, how far they have seen, and what changed in the version they have not. */
export type Watching = { id: string; title: string; latestVersion: number; lastSeenVersion: number; note?: string; summary: string; publishedAt: string; landing?: Landing }

/** The team links this person watches, newest publish first. */
export async function listWatching(idToken: string): Promise<Reply<Watching[]>> {
  const response = await ask('/me/watching', { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await refusal(response) }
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
  const response = await ask(
    `${sharePath(id)}/hooks`,
    { method: 'PUT', headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ url }) },
    WAIT_ASK,
  )
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await refusal(response) }
  const said = (await response.json().catch(() => null)) as Partial<TeamHook> | null
  if (!said || typeof said.n !== 'number' || typeof said.host !== 'string' || typeof said.last4 !== 'string') return { ok: false, reason: 'bad-answer' }
  // A channel just added is on, with nothing yet counted against it.
  return { ok: true, value: { n: said.n, host: said.host, last4: said.last4, failures: typeof said.failures === 'number' ? said.failures : 0, disabled: said.disabled === true } }
}

/** The channels a team link is told on, in the order they were added. Never their urls. */
export async function listTeamHooks(id: string, idToken: string): Promise<Reply<TeamHook[]>> {
  const response = await ask(`${sharePath(id)}/hooks`, { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await refusal(response) }
  const body = (await response.json().catch(() => null)) as { hooks?: TeamHook[] } | null
  return Array.isArray(body?.hooks) ? { ok: true, value: body.hooks } : { ok: false, reason: 'bad-answer' }
}

/** Takes one channel away. */
export async function removeTeamHook(id: string, n: number, idToken: string): Promise<Reply<undefined>> {
  const response = await ask(`${sharePath(id)}/hooks/${n}`, { method: 'DELETE', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await refusal(response) }
}

/** Sends a test message to one channel, so its url can be tried without a publish. */
export async function testTeamHook(id: string, n: number, idToken: string): Promise<Reply<undefined>> {
  const response = await ask(`${sharePath(id)}/hooks/${n}`, { method: 'POST', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await refusal(response) }
  const said = (await response.json().catch(() => null)) as { sent?: unknown } | null
  return said?.sent === true ? { ok: true, value: undefined } : { ok: false, reason: 'bad-answer' }
}

/** Copies the Google `hd` claim onto this Firebase user. The app must refresh its ID token after this. */
export async function startShareSession(idToken: string, googleIdToken: string): Promise<Reply<{ uid: string; hd: string | null }>> {
  const response = await fetch(`${service}/me/session`, {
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
  const response = await ask('/me/shares', { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await refusal(response) }
  const body = (await response.json().catch(() => null)) as { shares?: MyShare[] } | null
  return Array.isArray(body?.shares) ? { ok: true, value: body.shares } : { ok: false, reason: 'bad-answer' }
}


/** Stops an owned share by Firebase identity, without its word. */
export async function endOwnedShare(id: string, idToken: string): Promise<Reply<undefined>> {
  const response = await ask(sharePath(id), { method: 'DELETE', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_READ)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (response.status === 404) return { ok: true, value: undefined }
  return response.ok ? { ok: true, value: undefined } : { ok: false, reason: await refusal(response) }
}
