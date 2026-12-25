import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { FeedbackReceipt, FeedbackRequest } from '../io/linkFeedback.ts'
import type { Reply } from '../io/shareRequest.ts'
import { sendLinkFeedback } from '../io/teamFeedback.ts'
import { withToken } from '../io/withToken.ts'
import { forgetSentDraft } from './discussionDrafts.ts'

/** The answer to a send, or null when nobody is signed in or the account changed before the request was made. */
export type SendReply = Reply<FeedbackReceipt> | null

/*
 * Messages on their way to the service, by account and draft place. They are kept outside the form, because closing the
 * discussion removes the form while its request goes on.
 */
const running = new Map<string, Promise<SendReply>>()
const settledListeners = new Set<() => void>()

const keyOf = (uid: string | undefined, place: string): string => JSON.stringify([uid ?? null, place])

/** The send in progress for this place by the signed-in account, or null. */
export const runningSend = (place: string): Promise<SendReply> | null => running.get(keyOf(firebaseAuth().current()?.uid, place)) ?? null

/** Calls `listener` after each send has settled, whether or not its form is still open. Returns a function that stops it. */
export function onSendSettled(listener: () => void): () => void {
  settledListeners.add(listener)
  return () => { settledListeners.delete(listener) }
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
  const sending = send(draft.trim())
    .then((reply) => {
      if (reply?.ok && uid !== undefined) forgetSentDraft(uid, place, draft)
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
export function sendDiscussionChange(share: string, change: FeedbackRequest): Promise<SendReply> {
  const uid = firebaseAuth().current()?.uid
  return withToken<FeedbackReceipt>(async (token) => (firebaseAuth().current()?.uid === uid ? await sendLinkFeedback(share, change, token) : null))
}
