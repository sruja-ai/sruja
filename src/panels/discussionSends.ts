import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { FeedbackReceipt, FeedbackRequest } from '../io/linkFeedback.ts'
import type { ReviewReceipt, ReviewRequest } from '../io/linkReview.ts'
import type { Refusal, Reply } from '../io/shareRequest.ts'
import { sendLinkFeedback } from '../io/teamFeedback.ts'
import { sendLinkReview } from '../io/teamReview.ts'
import { withToken } from '../io/withToken.ts'
import { forgetSentDraft } from './discussionDrafts.ts'
import { mayHaveBeenSent } from './discussionWords.ts'

/** The answer to a send, or null when nobody is signed in or the account changed before the request was made. */
export type SendReply = Reply<FeedbackReceipt | ReviewReceipt> | null

/*
 * Messages and review decisions on their way to the service, by account and draft place. They are kept outside the form, because closing the
 * discussion removes the form while its request goes on.
 */
const running = new Map<string, Promise<SendReply>>()
/** Why the last send of a draft had no clear answer. Kept so that a form opened later still warns before a second send. */
const unclearSends = new Map<string, Refusal>()
const settledListeners = new Set<() => void>()

const keyOf = (uid: string | undefined, place: string): string => JSON.stringify([uid ?? null, place])

/** The send in progress for this place by the signed-in account, or null. */
export const runningSend = (place: string): Promise<SendReply> | null => running.get(keyOf(firebaseAuth().current()?.uid, place)) ?? null

/** Why the last send for this place by the signed-in account may have been kept without an answer, or null. */
export const unclearSend = (place: string): Refusal | null => unclearSends.get(keyOf(firebaseAuth().current()?.uid, place)) ?? null

/** Forgets an unclear send, once its draft is cancelled. */
export function forgetUnclearSend(place: string): void {
  unclearSends.delete(keyOf(firebaseAuth().current()?.uid, place))
}

/** Calls `listener` after each send has settled, whether or not its form is still open. Returns a function that stops it. */
export function onSendSettled(listener: () => void): () => void {
  settledListeners.add(listener)
  return () => { settledListeners.delete(listener) }
}

/** Says that a send the drafts do not know of has settled, so everything that follows the reviews asks for them again. */
export const tellSendSettled = (): void => {
  for (const listener of [...settledListeners]) listener()
}

/**
 * Sends the draft of a place and forgets it once the service has taken it. While one send is in progress for the place,
 * returns that one and sends nothing.
 */
export function sendDraft(place: string, draft: string, send: (text: string) => Promise<SendReply>): Promise<SendReply> {
  const uid = firebaseAuth().current()?.uid
  const key = keyOf(uid, place)
  const already = running.get(key)
  if (already) return already
  unclearSends.delete(key)
  const sending = send(draft.trim())
    .then((reply) => {
      if (reply?.ok && uid !== undefined) forgetSentDraft(uid, place, draft)
      if (reply?.ok === false && mayHaveBeenSent(reply.reason)) unclearSends.set(key, reply.reason)
      return reply
    })
    .finally(() => {
      running.delete(key)
      for (const listener of [...settledListeners]) listener()
    })
  running.set(key, sending)
  return sending
}

/** Sends one change as the account signed in now. Sends nothing and returns null if another account is signed in once the token is ready. */
export const sendDiscussionChange = (share: string, change: FeedbackRequest): Promise<SendReply> =>
  sendAsNow<FeedbackReceipt>((token) => sendLinkFeedback(share, change, token))

/** Sends one review request or decision, on the same terms as `sendDiscussionChange`. */
export const sendReviewChange = (share: string, change: ReviewRequest): Promise<SendReply> =>
  sendAsNow<ReviewReceipt>((token) => sendLinkReview(share, change, token))

function sendAsNow<T>(send: (token: string) => Promise<Reply<T>>): Promise<Reply<T> | null> {
  const uid = firebaseAuth().current()?.uid
  return withToken<T>(async (token) => (firebaseAuth().current()?.uid === uid ? await send(token) : null))
}
