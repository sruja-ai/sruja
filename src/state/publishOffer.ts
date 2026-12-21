import { useEffect, useMemo, useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { originOf, ownedRecordOf } from './teamLinks.ts'
import { useUi } from './ui.ts'

/**
 * Whether the open diagram's team link is this person's own, confirmed: this browser published from
 * it, and a Workspace account is in. A matching title alone proves nothing, and where the ownership
 * or the sign-in is uncertain the app offers Share, whose choice offers the sign-in. It is read
 * again whenever the sign-in changes, and whenever a sheet that may publish has closed.
 */
export function usePublishOffer(openId: string): boolean {
  const sharing = useUi((state) => state.sharing)
  const publishing = useUi((state) => state.publishing)
  // Who is in now, and again whenever the sign-in changes under the bar.
  const [who, setWho] = useState(() => firebaseAuth().current())
  useEffect(() => firebaseAuth().whenChanged(setWho), [])

  const from = useMemo(() => {
    // Read so the offer is worked out again when a sheet that may publish has closed.
    void sharing
    void publishing
    return originOf(openId)
  }, [openId, sharing, publishing])
  const record = from !== null ? ownedRecordOf(from.share) : null
  return record !== null && Boolean(who?.hd)
}
