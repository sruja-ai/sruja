import { useEffect } from 'react'
import { sharingOn } from '../io/share.ts'
import { useNotices } from '../state/notices.ts'
import { whenIdle } from './onDemandSheets.ts'

/** Returns how many discussions wait for the signed-in account, and keeps that up to date. Always 0 in a build with notices off. */
export function useWaitingDiscussions(): number {
  useEffect(() => {
    // Read directly, so a build with notices off drops the import.
    if (import.meta.env.VITE_DISCUSSION_NOTICES !== '1' || !sharingOn()) return
    let stop: (() => void) | undefined
    let isOver = false
    const cancel = whenIdle(() => {
      import('./followNotices.ts').then(
        (part) => { if (!isOver) stop = part.followNotices() },
        // Without it nothing is said to be waiting. The discussions themselves still open.
        () => {},
      )
    })
    return () => {
      isOver = true
      cancel()
      stop?.()
    }
  }, [])
  return useNotices((state) => state.notices.length)
}
