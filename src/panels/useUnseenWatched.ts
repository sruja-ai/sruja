import { useEffect, useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { listWatching, sharingOn } from '../io/share.ts'
import { followAccount, signedInAs } from '../state/account.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { unseenCount } from './more.ts'

/**
 * Keeps `unseenWatched`, the number of watched links with a version the signed-in account has not seen. It is asked for when the
 * account becomes known, which after a reload is some time after the first draw, and again when another diagram is opened or a
 * sheet that marks a link seen opens or closes. In a build with version reviews, `waitingReviews` is kept the same way. It is 0 once the account has changed, until the service answers for the new one.
 */
export function useUnseenWatched(): void {
  const openId = useDiagrams((state) => state.id)
  const library = useUi((state) => state.library)
  const sharing = useUi((state) => state.sharing)
  const reviewing = useUi((state) => state.versionReview)
  const [uid, setUid] = useState(() => firebaseAuth().current()?.uid ?? null)

  useEffect(() => {
    if (sharingOn()) return followAccount((account) => setUid(signedInAs(account)?.uid ?? null))
  }, [])
  // The count belongs to one account, so it goes when that account does.
  useEffect(() => () => {
    useUi.getState().setUnseenWatched(0)
    useUi.getState().setWaitingReviews(0)
  }, [uid])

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

  useEffect(() => {
    // The switch is read directly, so that a build with it off leaves the request out. See onDemandSheets.ts.
    if (import.meta.env.VITE_VERSION_REVIEW !== '1') return
    if (!sharingOn() || uid === null || library || reviewing) return
    let live = true
    void (async () => {
      const [{ fetchWaitingReviews }, token] = await Promise.all([import('../io/teamReview.ts'), firebaseAuth().idToken()])
      if (!token || !live) return
      const heard = await fetchWaitingReviews(token)
      if (live && heard.ok) useUi.getState().setWaitingReviews(heard.value.waiting.length)
    })().catch(() => undefined) // Offline, or the part could not be fetched: the dot says nothing, and the Library still does.
    return () => {
      live = false
    }
  }, [uid, library, reviewing])
}
