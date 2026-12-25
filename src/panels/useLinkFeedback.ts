import { useEffect, useRef, useState } from 'react'
import { onSendSettled } from './discussionSends.ts'
import { FEEDBACK_LOADING, followLinkFeedback } from './followLinkFeedback.ts'
import type { LinkFeedbackState } from './followLinkFeedback.ts'

/** The discussion of one team link while it is on screen. It is asked for again when the person comes back to the page, and after each message has been answered. */
export function useLinkFeedback(share: string): LinkFeedbackState & { refresh: () => void } {
  const [state, setState] = useState<LinkFeedbackState>(FEEDBACK_LOADING)
  const refresh = useRef<() => void>(() => {})

  useEffect(() => {
    const follower = followLinkFeedback(share, setState)
    refresh.current = follower.refresh
    const onReturn = () => {
      if (document.visibilityState === 'visible') follower.refresh()
    }
    document.addEventListener('visibilitychange', onReturn)
    const stopListening = onSendSettled(follower.refresh)
    return () => {
      stopListening()
      document.removeEventListener('visibilitychange', onReturn)
      follower.stop()
    }
  }, [share])

  return { ...state, refresh: () => refresh.current() }
}
