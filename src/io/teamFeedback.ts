import { isNumber, isRecord, isText } from '../model/guards.ts'
import type { FeedbackActor, FeedbackAnchor, FeedbackMessage, FeedbackReceipt, FeedbackRequest, FeedbackTarget, FeedbackThread, LinkFeedback } from './linkFeedback.ts'
import { sharePath } from './shareProtocol.ts'
import { askShareServiceFor, readRefusal, WAIT_ASK, WAIT_READ } from './shareRequest.ts'
import type { Reply } from './shareRequest.ts'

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
  if (value.scenario !== undefined) {
    if (value.kind !== 'link' && value.kind !== 'diagram') return false
    if (!isRecord(value.scenario)) return false
    const { flow, step } = value.scenario
    if (!isText(flow) || !flow.trim() || (step !== undefined && (!isText(step) || !step.trim()))) return false
  }
  if (value.kind === 'link') return true
  if (value.kind === 'diagram') return isText(value.diagram)
  if (value.diagram !== null && !isText(value.diagram)) return false
  if (value.kind === 'question') return isText(value.question) && (value.about === undefined || isTarget(value.about))
  return isTarget(value)
}

function isThread(value: unknown): value is FeedbackThread {
  if (!isRecord(value) || !isText(value.id) || !isNumber(value.version) || !Number.isInteger(value.version) || value.version < 1 || !isAnchor(value.anchor) || !isText(value.words) ||
      (value.latestVersion !== undefined && (!isNumber(value.latestVersion) || !Number.isSafeInteger(value.latestVersion) || value.latestVersion < value.version)) ||
      !Array.isArray(value.messages) || value.messages.length === 0 || !value.messages.every(isMessage) ||
      (value.changed !== undefined && !isActor(value.changed)) || (value.followUp !== undefined && !isFollowUp(value.followUp)) ||
      (value.events !== undefined && (!Array.isArray(value.events) || value.events.length > 25 || !value.events.every(isEvent))) ||
      (value.omittedEvents !== undefined && (!isNumber(value.omittedEvents) || !Number.isInteger(value.omittedEvents) || value.omittedEvents < 0)) ||
      ![value.resolved, value.canResolve, value.current, value.inHistory].every((flag) => typeof flag === 'boolean')) return false
  return true
}

function isTask(value: unknown): boolean {
  if (!isRecord(value) || !isText(value.owner) || !value.owner.trim() || value.owner !== value.owner.trim() || value.owner.length > 100 ||
      !isText(value.text) || !value.text.trim() || value.text !== value.text.trim() || value.text.length > 500 || !isText(value.due) || !/^\d{4}-\d{2}-\d{2}$/.test(value.due)) return false
  const date = new Date(`${value.due}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value.due
}

function isFollowUp(value: unknown): boolean {
  if (!isActor(value) || !isRecord(value)) return false
  const followUp = value as Record<string, unknown>
  return isNumber(followUp.revision) && Number.isInteger(followUp.revision) && followUp.revision >= 1 &&
    (followUp.task === null || isTask(followUp.task))
}

function isEvent(value: unknown): boolean {
  if (!isActor(value) || !('action' in value)) return false
  if ('verification' in value) {
    const v = value.verification
    return value.action === 'resolve' && isRecord(v) && isNumber(v.version) && Number.isSafeInteger(v.version) && v.version > 0 &&
      isText(v.note) && !!v.note.trim() && v.note.length <= 500
  }
  if (value.action === 'resolve' || value.action === 'reopen') return true
  return value.action === 'follow-up' && isFollowUp(value)
}

/** Reads every thread of a team link, oldest first. An answer with a thread that cannot be read is refused whole, so none goes missing unsaid. */
export async function fetchLinkFeedback(id: string, token: string): Promise<Reply<LinkFeedback>> {
  const response = await askShareServiceFor(`${sharePath(id)}/feedback`, { headers: { Authorization: `Bearer ${token}` } }, WAIT_ASK)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response), status: response.status }
  const body: unknown = await response.json().catch(() => null)
  if (!isRecord(body) || !isTime(body.linkMadeAt) || !Array.isArray(body.threads) || !body.threads.every(isThread)) return { ok: false, reason: 'bad-answer' }
  return { ok: true, value: { linkMadeAt: body.linkMadeAt, threads: body.threads, ...(body.canComment === false ? { canComment: false } : {}) } }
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
