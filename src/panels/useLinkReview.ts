import { useCallback } from 'react'
import type { LinkReview, ReviewQueue } from '../io/linkReview.ts'
import { fetchLinkReview, fetchWaitingReviews } from '../io/teamReview.ts'
import { followForAccount } from './followForAccount.ts'
import type { Followed } from './followForAccount.ts'
import { useFollowing } from './useFollowing.ts'

/** The reviews of one team link while they are on screen. */
export function useLinkReview(share: string): Followed<LinkReview> & { refresh: () => void } {
  const follow = useCallback((tell: (state: Followed<LinkReview>) => void) => followForAccount((token) => fetchLinkReview(share, token), tell), [share])
  return useFollowing(follow, { status: 'loading', heard: null, refusal: null })
}

const followWaiting = (tell: (state: Followed<ReviewQueue>) => void) => followForAccount(fetchWaitingReviews, tell)

/** What waits for the signed-in person's decision, on every link, while it is on screen. */
export function useWaitingReviews(): Followed<ReviewQueue> & { refresh: () => void } {
  return useFollowing(followWaiting, { status: 'loading', heard: null, refusal: null })
}

/**
 * The same queue for the inbox, which stands on its own in builds with version reviews too. The switch is read directly,
 * so such a build keeps neither the request nor the module, and the inbox draws itself without a review part.
 */
const followInboxReviews = (tell: (state: Followed<ReviewQueue>) => void): { refresh: () => void; stop: () => void } => {
  if (import.meta.env.VITE_VERSION_REVIEW !== '1') {
    tell({ status: 'signed-out', heard: null, refusal: null })
    return { refresh: () => {}, stop: () => {} }
  }
  return followForAccount(fetchWaitingReviews, tell)
}

/** What waits for the signed-in person's decision, while the inbox stands. Empty in a build with version reviews off. */
export function useInboxReviews(): Followed<ReviewQueue> & { refresh: () => void } {
  return useFollowing(followInboxReviews, { status: 'loading', heard: null, refusal: null })
}
