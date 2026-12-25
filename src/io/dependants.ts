import { isNumber, isRecord, isText } from '../model/guards.ts'
import { SHARE_ID, sharePath } from './shareProtocol.ts'
import { WAIT_ASK, askShareServiceFor, readRefusal } from './shareRequest.ts'
import type { Reply } from './shareRequest.ts'

/** A published system with a block that stands for the one asked about. */
export type Dependant = { id: string; title: string; team: string; version: number; publishedAt: string }

/**
 * Reads the systems that point at a team link, by title: those listed in the Workspace directory that this person can
 * open. Returns null where the service has this switched off, which it answers like an address it does not know.
 */
export async function fetchDependants(id: string, token: string): Promise<Reply<Dependant[] | null>> {
  const response = await askShareServiceFor(`${sharePath(id)}/dependants`, { headers: { Authorization: `Bearer ${token}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) {
    const reason = await readRefusal(response)
    // A fault in the service is `unknown` too, with another status.
    return reason === 'unknown' && response.status === 404 ? { ok: true, value: null } : { ok: false, reason }
  }
  const said: unknown = await response.json().catch(() => null)
  // A list with an entry that cannot be read is refused whole: a system left out unsaid would look like one that does not depend.
  return isRecord(said) && Array.isArray(said.systems) && said.systems.every(isDependant)
    ? { ok: true, value: said.systems.map(({ id: link, title, team, version, publishedAt }) => ({ id: link, title, team, version, publishedAt: Number.isNaN(Date.parse(publishedAt)) ? '' : publishedAt })) }
    : { ok: false, reason: 'bad-answer' }
}

const isDependant = (value: unknown): value is Dependant =>
  isRecord(value) && isText(value.id) && SHARE_ID.test(value.id) && isText(value.title) && isText(value.team) && isNumber(value.version) && isText(value.publishedAt)
