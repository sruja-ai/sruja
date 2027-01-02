import { isRecord, isText } from '../model/guards.ts'
import type { AccessChange, AccessChangeKind, AccessRequest, AccessRequestOn, LinkAccess } from './linkAccess.ts'
import { sharePath } from './shareProtocol.ts'
import { askShareServiceFor, readRefusal, WAIT_ASK } from './shareRequest.ts'
import type { Reply } from './shareRequest.ts'

const CHANGE_KINDS: readonly AccessChangeKind[] = ['invited', 'removed', 'accepted', 'declined', 'left', 'offered', 'withdrawn', 'refused-offer', 'took-over', 'named-reader', 'removed-reader', 'restricted', 'opened']

function isChange(value: unknown): value is AccessChange {
  return isRecord(value) && isText(value.at) && Number.isFinite(Date.parse(value.at)) && isText(value.by) &&
    CHANGE_KINDS.some((kind) => kind === value.kind) && (value.who === undefined || isText(value.who))
}

function isPublisher(value: unknown): value is { email: string; accepted: boolean } {
  return isRecord(value) && isText(value.email) && typeof value.accepted === 'boolean'
}

function isReader(value: unknown): value is { email: string; bound: boolean } {
  return isRecord(value) && isText(value.email) && typeof value.bound === 'boolean' && (value.role === undefined || value.role === 'viewer' || value.role === 'commenter')
}

function readAccess(value: unknown): LinkAccess | null {
  if (!isRecord(value)) return null
  const { part, audience, invitedBy, offeredBy, owned } = value
  const revision = isText(value.revision) ? { revision: value.revision } : {}
  if (part === 'owner') {
    if (!isRecord(owned) || (owned.audience !== 'workspace' && owned.audience !== 'named') ||
      !Array.isArray(owned.readers) || !owned.readers.every(isReader) ||
      !Array.isArray(owned.publishers) || !owned.publishers.every(isPublisher) ||
      !Array.isArray(owned.changes) || !owned.changes.every(isChange)) return null
    const { publishers, offeredTo, changes } = owned
    return { part, ...revision, owned: { ...(owned.personalTeam === true ? { personalTeam: true } : {}), audience: owned.audience, readers: owned.readers, publishers, changes, ...(isText(offeredTo) ? { offeredTo } : {}) } }
  }
  if (part !== 'publisher' && part !== 'invited' && part !== 'reader') return null
  return {
    part,
    ...revision,
    ...(audience === 'workspace' || audience === 'named' ? { audience } : {}),
    ...(part === 'invited' && isText(invitedBy) ? { invitedBy } : {}),
    ...(isText(offeredBy) ? { offeredBy } : {}),
  }
}

function askTeamAccess(id: string, token: string, change?: undefined, forRenewal?: boolean): Promise<Reply<LinkAccess>>
function askTeamAccess(id: string, token: string, change: AccessRequest | AccessRequestOn): Promise<Reply<LinkAccess | null>>
async function askTeamAccess(id: string, token: string, change?: AccessRequest | AccessRequestOn, forRenewal = false): Promise<Reply<LinkAccess | null>> {
  const response = await askShareServiceFor(`${sharePath(id)}/access${forRenewal ? '?for=renewal' : ''}`, {
    method: change ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, ...(change ? { 'Content-Type': 'application/json' } : {}) },
    ...(change ? { body: JSON.stringify(change) } : {}),
  }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response), status: response.status }
  // Leaving can end the right to read. The service then confirms it with an empty 204 and says nothing about the link.
  if (response.status === 204) return { ok: true, value: null }
  const body: unknown = await response.json().catch(() => null)
  if (forRenewal && isRecord(body) && body.part === 'owner' && (body.audience === 'workspace' || body.audience === 'named')) {
    return { ok: true, value: { part: 'owner', audience: body.audience } }
  }
  const value = readAccess(body)
  return value ? { ok: true, value } : { ok: false, reason: 'bad-answer' }
}

/** Reads what the signed-in teammate may know about access to this link. */
export function fetchLinkAccess(id: string, token: string): Promise<Reply<LinkAccess>> {
  return askTeamAccess(id, token)
}

/** Reads the audience an owner may confirm to renew a link that has expired. */
export function fetchRenewalAccess(id: string, token: string): Promise<Reply<LinkAccess>> {
  return askTeamAccess(id, token, undefined, true)
}

/**
 * Changes access once and returns what the signed-in teammate may know afterward, or null when they left and may no longer
 * open the link. With the `revision` they were shown, it is refused with `changed` when the access is another one by now.
 */
export function changeLinkAccess(id: string, change: AccessRequest, token: string, revision?: string): Promise<Reply<LinkAccess | null>> {
  return askTeamAccess(id, token, revision === undefined && change.action !== 'settle' ? change : { change, revision })
}
