import { isNumber, isRecord, isText } from '../model/guards.ts'
import type { FeedbackActor, FeedbackAnchor, FeedbackMessage, FeedbackReceipt, FeedbackRequest, FeedbackTarget, FeedbackThread, LinkFeedback } from './linkFeedback.ts'
import { sharePath } from './shareProtocol.ts'
import { askShareServiceFor, readRefusal, WAIT_ASK, WAIT_READ } from './shareRequest.ts'
import type { Reply } from './shareRequest.ts'

/** Whether this build offers the discussion of a team link. The share service has its own switch for writing. */
export const DISCUSSION_ON = import.meta.env.VITE_TEAM_DISCUSSION === '1'

const isTime = (value: unknown): value is string => isText(value) && Number.isFinite(Date.parse(value))

function isActor(value: unknown): value is FeedbackActor {
  return isRecord(value) && isText(value.by) && isTime(value.at)
}

const isMessage = (value: unknown): value is FeedbackMessage => isActor(value) && 'text' in value && isText(value.text)

function isTarget(value: unknown): value is FeedbackTarget {
  return isRecord(value) && (value.kind === 'block' || value.kind === 'connection') && isText(value.id)
}

function isAnchor(value: unknown): value is FeedbackAnchor {
  if (!isRecord(value)) return false
  if (value.kind === 'link') return true
  if (value.kind === 'diagram') return isText(value.diagram)
  if (value.diagram !== null && !isText(value.diagram)) return false
  if (value.kind === 'question') return isText(value.question) && (value.about === undefined || isTarget(value.about))
  return isTarget(value)
}

function isThread(value: unknown): value is FeedbackThread {
  return isRecord(value) && isText(value.id) && isNumber(value.version) && isAnchor(value.anchor) && isText(value.words) &&
    Array.isArray(value.messages) && value.messages.length > 0 && value.messages.every(isMessage) &&
    (value.changed === undefined || isActor(value.changed)) &&
    [value.resolved, value.canResolve, value.current, value.inHistory].every((flag) => typeof flag === 'boolean')
}

/** Reads every thread of a team link, oldest first. An answer with a thread that cannot be read is refused whole, so none goes missing unsaid. */
export async function fetchLinkFeedback(id: string, token: string): Promise<Reply<LinkFeedback>> {
  const response = await askShareServiceFor(`${sharePath(id)}/feedback`, { headers: { Authorization: `Bearer ${token}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response), status: response.status }
  const body: unknown = await response.json().catch(() => null)
  if (!isRecord(body) || !isTime(body.linkMadeAt) || !Array.isArray(body.threads) || !body.threads.every(isThread)) return { ok: false, reason: 'bad-answer' }
  return { ok: true, value: { linkMadeAt: body.linkMadeAt, threads: body.threads } }
}

/**
 * Sends one change to the discussion of a team link. Returns the id of its thread. After `no-answer`, `bad-answer` or
 * `unknown` the change may have been kept all the same.
 */
export async function sendLinkFeedback(id: string, change: FeedbackRequest, token: string): Promise<Reply<FeedbackReceipt>> {
  const response = await askShareServiceFor(
    `${sharePath(id)}/feedback`,
    { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(change) },
    WAIT_READ,
  )
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response), status: response.status }
  const body: unknown = await response.json().catch(() => null)
  return isRecord(body) && isText(body.id) ? { ok: true, value: { id: body.id } } : { ok: false, reason: 'bad-answer' }
}
