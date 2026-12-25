import type { LinkFeedback } from '../io/linkFeedback.ts'
import { shareRefusalReason } from '../io/shareRequest.ts'
import { fetchLinkFeedback } from '../io/teamFeedback.ts'
import { followForAccount } from './followForAccount.ts'
import type { Followed } from './followForAccount.ts'

/** What the page knows of the discussion of a link. `feedback` is what this account may read, as last heard. */
export type LinkFeedbackState = {
  status: Followed<LinkFeedback>['status']
  feedback: LinkFeedback | null
  /** Why the last ask was refused, in words for the person. What was heard before may still stand beside it. */
  trouble: string | null
  /** Whether the service asks for a newer sign-in, which another try alone cannot give. */
  needsSignIn?: boolean
}

export const FEEDBACK_LOADING: LinkFeedbackState = { status: 'loading', feedback: null, trouble: null }

/** Follows the discussion of one team link for whoever is signed in, and tells each change of it until stopped. */
export function followLinkFeedback(share: string, tell: (state: LinkFeedbackState) => void): { refresh: () => void; stop: () => void } {
  return followForAccount((token) => fetchLinkFeedback(share, token), ({ status, heard, refusal }) => tell({
    status, feedback: heard, trouble: refusal === null ? null : shareRefusalReason(refusal, 'open'), ...(refusal === 'word' && { needsSignIn: true }),
  }))
}
