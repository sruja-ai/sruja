import { useCallback } from 'react'
import { FEEDBACK_LOADING, followLinkFeedback } from './followLinkFeedback.ts'
import type { LinkFeedbackState } from './followLinkFeedback.ts'
import { useFollowing } from './useFollowing.ts'

/** The discussion of one team link while it is on screen. */
export function useLinkFeedback(share: string): LinkFeedbackState & { refresh: () => void } {
  return useFollowing(useCallback((tell: (state: LinkFeedbackState) => void) => followLinkFeedback(share, tell), [share]), FEEDBACK_LOADING)
}
