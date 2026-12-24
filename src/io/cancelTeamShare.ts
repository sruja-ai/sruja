import { sharePath } from './shareProtocol.ts'
import { WAIT_ASK, askShareServiceFor, readRefusal } from './shareRequest.ts'
import type { Reply } from './shareRequest.ts'

/**
 * Asks whether a first publish whose answer was lost made a link of this person's. Where it did not, the service refuses it
 * if it arrives later.
 */
export async function cancelTeamShare(id: string, idToken: string): Promise<Reply<{ made: boolean }>> {
  const response = await askShareServiceFor(`${sharePath(id)}/cancel`, { method: 'POST', headers: { Authorization: `Bearer ${idToken}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response) }
  const said = (await response.json().catch(() => null)) as { made?: unknown } | null
  return typeof said?.made === 'boolean' ? { ok: true, value: { made: said.made } } : { ok: false, reason: 'bad-answer' }
}
