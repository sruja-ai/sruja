import { firebaseAuth } from '../io/firebaseAuth.ts'
import type { LinkFeedback } from '../io/linkFeedback.ts'
import { shareRefusalReason } from '../io/shareRequest.ts'
import type { Refusal } from '../io/shareRequest.ts'
import { fetchLinkFeedback } from '../io/teamFeedback.ts'
import { withToken } from '../io/withToken.ts'

/** What the page knows of the discussion of a link. `feedback` is what this account may read, as last heard. */
export type LinkFeedbackState = {
  status: 'loading' | 'signed-out' | 'ready' | 'refused'
  feedback: LinkFeedback | null
  /** Why the last ask was refused, in words for the person. What was heard before may still stand beside it. */
  trouble: string | null
  /** Whether the service asks for a newer sign-in, which another try alone cannot give. */
  needsSignIn?: boolean
}

export const FEEDBACK_LOADING: LinkFeedbackState = { status: 'loading', feedback: null, trouble: null }

/** These say nothing of the right to read, so what was heard before still stands. */
const PASSING: readonly Refusal[] = ['no-answer', 'bad-answer', 'often', 'setup', 'unknown']

/**
 * Follows the discussion of one team link for whoever is signed in, and tells each change of it until stopped. Another
 * account starts with nothing on show, and an answer asked for before the change, or before a newer ask, is dropped.
 */
export function followLinkFeedback(share: string, tell: (state: LinkFeedbackState) => void): { refresh: () => void; stop: () => void } {
  const auth = firebaseAuth()
  let uid = auth.current()?.uid ?? null
  let latestAsk = 0
  let heard: LinkFeedback | null = null

  const ask = async () => {
    const thisAsk = ++latestAsk
    tell({ status: 'loading', feedback: heard, trouble: null })
    const reply = await withToken((token) => fetchLinkFeedback(share, token))
    if (thisAsk !== latestAsk) return
    if (reply === null) {
      heard = null
      tell({ status: 'signed-out', feedback: null, trouble: null })
    } else if (reply.ok) {
      heard = reply.value
      tell({ status: 'ready', feedback: heard, trouble: null })
    } else {
      if (!PASSING.includes(reply.reason)) heard = null
      tell({ status: 'refused', feedback: heard, trouble: shareRefusalReason(reply.reason, 'open'), ...(reply.reason === 'word' && { needsSignIn: true }) })
    }
  }

  const unsubscribe = auth.whenChanged((who) => {
    const next = who?.uid ?? null
    if (next === uid) return
    uid = next
    heard = null
    void ask()
  })
  void ask()
  return {
    refresh: () => void ask(),
    stop: () => {
      latestAsk++
      unsubscribe()
    },
  }
}
