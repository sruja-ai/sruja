import { isRecord } from '../model/guards.ts'
import { REVIEWER_LIMIT, sharePath } from './shareProtocol.ts'
import { askShareServiceFor, WAIT_ASK } from './shareRequest.ts'

export type VersionStanding = {
  outcome: 'approved' | 'changes' | 'waiting' | 'unrequested'
  total: number
  approved: number
  changes: number
  lastApproved: number | null
  /** Outstanding reviewers who cannot open the link. Omitted when access is private or unchecked. */
  missingAccess?: number
}

const count = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0

/** Keep only internally consistent counts. An older approval never applies to the current version. */
export function readStanding(value: unknown, version: unknown): VersionStanding | null {
  if (!isRecord(value) || !count(version) || !version) return null
  const { total, approved, changes, lastApproved } = value
  if (!count(total) || !count(approved) || !count(changes) || approved + changes > total || total > REVIEWER_LIMIT) return null
  if (lastApproved !== null && (!count(lastApproved) || !lastApproved || lastApproved > version)) return null
  const outcome = !total ? 'unrequested' : changes ? 'changes' : approved === total ? 'approved' : 'waiting'
  if (outcome !== value.outcome || (lastApproved === version) !== (outcome === 'approved')) return null
  const { missingAccess } = value
  if (missingAccess !== undefined && (!count(missingAccess) || missingAccess > total - approved - changes)) return null
  return { outcome, total, approved, changes, lastApproved, ...(missingAccess !== undefined && { missingAccess }) }
}

export function standingText(state: VersionStanding, version: number) {
  const label = { approved: 'Approved', changes: 'Changes requested', waiting: 'Waiting for decisions', unrequested: 'No review requested' }[state.outcome]
  const votes = state.total ? ` · ${state.approved}/${state.total} approved · ${state.changes} requested changes` : ''
  const prior = state.lastApproved && state.lastApproved < version ? ` · Last approved v${state.lastApproved}` : ''
  const access = state.missingAccess ? ` · ${state.missingAccess} awaiting access` : ''
  return `v${version} · ${label}${votes}${access}${prior}`
}

/** Check the creation time as well as the version because a stopped link can be recreated under the same id. */
export async function versionStanding(id: string, token: string, made: string | undefined, version: number) {
  if (!made || !Number.isFinite(Date.parse(made))) return null
  try {
    const response = await askShareServiceFor(sharePath(id) + '/review?view=standing', {
      method: 'GET', headers: { Authorization: 'Bearer ' + token },
    }, WAIT_ASK)
    if (typeof response === 'string' || !response.ok) return null
    const body: unknown = await response.json()
    if (!isRecord(body) || body.version !== version || body.linkMadeAt !== made) return null
    return readStanding(body, version)
  } catch {
    return null
  }
}
