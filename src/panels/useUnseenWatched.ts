import { useEffect, useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { listWatching, sharingOn } from '../io/share.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { unseenCount } from './more.ts'

/**
 * Keeps `unseenWatched`, the number of watched links with a version the signed-in account has not seen. It is asked for when the
 * account becomes known, which after a reload is some time after the first draw, and again when another diagram is opened or a
 * sheet that marks a link seen opens or closes. It is 0 once the account has changed, until the service answers for the new one.
 */
export function useUnseenWatched(): void {
  const openId = useDiagrams((state) => state.id)
  const library = useUi((state) => state.library)
  const sharing = useUi((state) => state.sharing)
  const [uid, setUid] = useState(() => firebaseAuth().current()?.uid ?? null)

  useEffect(() => {
    if (sharingOn()) return firebaseAuth().whenChanged((who) => setUid(who?.uid ?? null))
  }, [])
  // The count belongs to one account, so it goes when that account does.
  useEffect(() => () => useUi.getState().setUnseenWatched(0), [uid])

  useEffect(() => {
    if (!sharingOn() || uid === null) return
    let live = true
    void (async () => {
      const token = await firebaseAuth().idToken()
      if (!token || !live) return
      const heard = await listWatching(token)
      if (live && heard.ok) useUi.getState().setUnseenWatched(unseenCount(heard.value))
    })()
    return () => {
      live = false
    }
  }, [uid, openId, library, sharing])
}
