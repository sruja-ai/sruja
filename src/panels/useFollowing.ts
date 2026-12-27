import { useEffect, useRef, useState } from 'react'
import { onSendSettled } from './discussionSends.ts'

/** A follow that returns null has nothing to follow: nothing is asked, and nothing is listened for. */
type Follow<S> = (tell: (state: S) => void) => { refresh: () => void; stop: () => void } | null

/**
 * What the share service tells the signed-in account while it is on screen. It is asked for again when the person comes
 * back to the page, and after each message or decision has been answered. `follow` must stay the same function between draws.
 */
export function useFollowing<S>(follow: Follow<S>, atFirst: S): S & { refresh: () => void } {
  const [state, setState] = useState<S>(atFirst)
  const refresh = useRef<() => void>(() => {})

  useEffect(() => {
    const follower = follow(setState)
    // Where there is nothing to follow, as a diagram that came from no team link, nothing is listened for either, and
    // nothing of the one followed before is asked again.
    if (follower === null) {
      refresh.current = () => {}
      return
    }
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
  }, [follow])

  return { ...state, refresh: () => refresh.current() }
}
