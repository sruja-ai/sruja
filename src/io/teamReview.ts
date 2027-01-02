import { isNumber, isRecord, isText } from '../model/guards.ts'
import type { LinkReview, ReviewDecision, ReviewerNotice, ReviewerReplacement, ReviewerView, ReviewQueue, ReviewReceipt, ReviewRequest, ReviewView, WaitingReview } from './linkReview.ts'
import { SHARE_ID, sharePath } from './shareProtocol.ts'
import { askShareServiceFor, readRefusal, WAIT_ASK, WAIT_READ } from './shareRequest.ts'
import type { Reply } from './shareRequest.ts'

const isTime = (value: unknown): value is string => isText(value) && Number.isFinite(Date.parse(value))
const isOutcome = (value: unknown): value is ReviewView['outcome'] => value === 'approved' || value === 'changes' || value === 'waiting'

const isDecision = (value: unknown): value is ReviewDecision =>
  isRecord(value) && isText(value.by) && isTime(value.at) && (value.outcome === 'approve' || value.outcome === 'changes') && isText(value.reason)

const isNotice = (value: unknown): value is ReviewerNotice =>
  isRecord(value) && (value.state === 'sent' || value.state === 'sending' || value.state === 'uncertain') && isTime(value.at)

const isReviewer = (value: unknown): value is ReviewerView =>
  isRecord(value) && isText(value.by) && (value.canOpen === undefined || typeof value.canOpen === 'boolean') && (value.notified === undefined || isNotice(value.notified)) &&
  (value.chatAvailable === undefined || typeof value.chatAvailable === 'boolean') &&
  (value.chatNotified === undefined || isNotice(value.chatNotified)) &&
  (value.teamsNotified === undefined || isNotice(value.teamsNotified)) &&
  (value.decision === null || isDecision(value.decision))

const isReplacement = (value: unknown): value is ReviewerReplacement =>
  isRecord(value) && isText(value.by) && isTime(value.at) && isText(value.from) && isText(value.to)

const isReview = (value: unknown): value is ReviewView =>
  isRecord(value) && isNumber(value.version) && isText(value.askedBy) && isTime(value.askedAt) && isText(value.note) && isText(value.publishedBy) &&
  (value.chatActions === undefined ? value.chatRevision === undefined : typeof value.chatActions === 'boolean' && isText(value.chatRevision)) &&
  (value.slackActions === undefined || typeof value.slackActions === 'boolean') &&
  (value.comments === undefined || (Array.isArray(value.comments) && value.comments.every(one =>
    isRecord(one) && (one.chat === undefined || one.chat === true) && isText(one.by) && isTime(one.at) && isText(one.text)))) &&
  typeof value.inHistory === 'boolean' && typeof value.canDecide === 'boolean' && typeof value.canReplace === 'boolean' && isOutcome(value.outcome) &&
  Array.isArray(value.reviewers) && value.reviewers.every(isReviewer) && Array.isArray(value.decisions) && value.decisions.every(isDecision) &&
  Array.isArray(value.replaced) && value.replaced.every(isReplacement) &&
  (value.mine === null || isDecision(value.mine))

const isApproved = (value: unknown): value is LinkReview['approved'] =>
  value === null || (isRecord(value) && isNumber(value.version) && Array.isArray(value.by) && value.by.every(isText) && isTime(value.at))

const isWaiting = (value: unknown): value is WaitingReview =>
  isRecord(value) && isText(value.id) && SHARE_ID.test(value.id) && isText(value.title) && isNumber(value.version) && isNumber(value.latestVersion) &&
  isText(value.askedBy) && isTime(value.askedAt) && isText(value.note)

/** Sends one review request and returns the body of its answer, or why there is none. */
async function askReviews(path: string, token: string, change?: ReviewRequest | ChatRequest): Promise<Reply<unknown>> {
  const init: RequestInit = change === undefined
    ? { headers: { Authorization: `Bearer ${token}` } }
    : { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(change) }
  const response = await askShareServiceFor(path, init, change === undefined ? WAIT_ASK : WAIT_READ)
  if (typeof response === 'string') return { ok: false, reason: response }
  if (!response.ok) return { ok: false, reason: await readRefusal(response), status: response.status }
  return { ok: true, value: await response.json().catch(() => null) }
}

/** Reads the reviews of a team link. An answer with a review that cannot be read is refused whole, so no decision goes missing unsaid. */
export async function fetchLinkReview(id: string, token: string): Promise<Reply<LinkReview>> {
  const answer = await askReviews(`${sharePath(id)}/review`, token)
  if (!answer.ok) return answer
  const body = answer.value
  if (!isRecord(body) || !isTime(body.linkMadeAt) || !isNumber(body.version) || typeof body.canRequest !== 'boolean' || !isApproved(body.approved) ||
    !Array.isArray(body.reviews) || !body.reviews.every(isReview)) return { ok: false, reason: 'bad-answer' }
  const { linkMadeAt, version, canRequest, approved, reviews } = body
  return { ok: true, value: { linkMadeAt, version, canRequest, approved, reviews } }
}

/**
 * Asks for the review of a version, sends a decision on one, or replaces a reviewer. After `no-answer`, `bad-answer` or `unknown` the service
 * may have kept it all the same.
 */
export async function sendLinkReview(id: string, change: ReviewRequest, token: string): Promise<Reply<ReviewReceipt>> {
  const answer = await askReviews(`${sharePath(id)}/review`, token, change)
  if (!answer.ok) return answer
  const body = answer.value
  return isRecord(body) && isNumber(body.version) && isOutcome(body.outcome)
    ? { ok: true, value: { version: body.version, outcome: body.outcome } }
    : { ok: false, reason: 'bad-answer' }
}

/** Reads the versions that wait for this person's decision, on every link they can open. */
export async function fetchWaitingReviews(token: string): Promise<Reply<ReviewQueue>> {
  const answer = await askReviews('/reviews', token)
  if (!answer.ok) return answer
  const body = answer.value
  if (!isRecord(body) || !Array.isArray(body.waiting) || !body.waiting.every(isWaiting)) return { ok: false, reason: 'bad-answer' }
  return { ok: true, value: { waiting: body.waiting, more: body.more === true } }
}

type ChatRequest = { action: 'chat-notify'; version: number; linkMadeAt: string; reviewer: string }
export async function notifyInChat(id: string, change: ChatRequest, token: string): Promise<Reply<{ state: ReviewerNotice['state'] }>> {
  const answer = await askReviews(sharePath(id) + '/review', token, change)
  if (!answer.ok) return answer
  const body = answer.value
  if (isRecord(body) && (body.state === 'sent' || body.state === 'sending' || body.state === 'uncertain')) {
    return { ok: true, value: { state: body.state } }
  }
  return { ok: false, reason: 'bad-answer' }
}
