export { type SharedLink, type OpenedLink, isLinkMadeAt, newShareId, newShareWord, linkTo, linkToHere, versionLinkTo, sharedLinkIn, linkTargetIn, systemInLink } from './shareAddress.ts'
import type { Landing } from './compare.ts'
import { EDIT_HEADER, PROOF_HEADER, sharePath } from './shareProtocol.ts'
import { WAIT_ASK, WAIT_READ, WAIT_SEND, askShareServiceFor, readRefusal } from './shareRequest.ts'
import type { Reply } from './shareRequest.ts'

export { shareFetchIs, shareRefusalReason, shareServiceIs, sharingOn } from './shareRequest.ts'
export type { Refusal, Reply } from './shareRequest.ts'

/*
 * The app's side of sharing: the shape of a link and the calls to the share service. A link carries
 * the share's name and its key after the # of the page address; the browser never sends the # to a
 * server, so the key stays local. The service address is set per build; without one, no link is
 * offered.
 */

export type ShareConfig = {
  personalTeams?: true
  /** Set when the service accepts GitHub accounts. */
  githubSignIn?: true
  /** The key of the check the service wants proof of a person from, or null where it asks for none. */
  turnstile: string | null
  maxBytes: number
  days: number
}

let askingService: Promise<Reply<ShareConfig>> | null = null

/** Fetches the service's requirements: whether a proof is required, the size cap and the link lifetimes. Calls made while one is on its way share its answer. */
export function askShareService(): Promise<Reply<ShareConfig>> {
  askingService ??= fetchShareConfig().finally(() => {
    askingService = null
  })
  return askingService
}

async function fetchShareConfig(): Promise<Reply<ShareConfig>> {
  const response = await askShareServiceFor('/config', { method: 'GET' }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const said = (await response.json().catch(() => null)) as Partial<ShareConfig> | null
  if (!said || typeof said.maxBytes !== 'number' || typeof said.days !== 'number') return { ok: false, reason: 'bad-answer' }
  return { ok: true, value: { turnstile: typeof said.turnstile === 'string' ? said.turnstile : null, maxBytes: said.maxBytes, days: said.days, ...(said.personalTeams === true ? { personalTeams: true } : {}), ...(said.githubSignIn === true ? { githubSignIn: true } : {}) } }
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
): Promise<Reply<{ diagram: unknown; linkMadeAt?: string; note: string; publishedAt: string; publishedBy: string; summary: string; landing?: Landing }>> {
  const response = await askShareServiceFor(`${sharePath(id)}/versions/${n}`, { method: 'GET', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_READ)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const said = (await response.json().catch(() => null)) as { diagram?: unknown; version?: unknown; linkMadeAt?: unknown; note?: string; publishedAt?: string; publishedBy?: string; summary?: string; landing?: unknown } | null
  if (!said || typeof said.publishedAt !== 'string' || typeof said.publishedBy !== 'string') return { ok: false, reason: 'bad-answer' }
  if (said.version !== undefined && said.version !== n) return { ok: false, reason: 'bad-answer' }
  const landing = readLanding(said.landing)
  return {
    ok: true,
    value: {
      diagram: said.diagram ?? null,
      ...(typeof said.linkMadeAt === 'string' && said.linkMadeAt !== '' ? { linkMadeAt: said.linkMadeAt } : {}),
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
