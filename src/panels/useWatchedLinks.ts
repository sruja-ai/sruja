import { useEffect, useState } from 'react'
import { firebaseAuth } from '../io/firebaseAuth.ts'
import { listWatching, shareRefusalReason, unwatchTeam, watchTeam } from '../io/share.ts'

/**
 * Reads which team links the person watches, and starts or ends a watch. The set is null until it is known. It is read
 * again when `changes` goes up, and `onChanged` runs after a watch was changed here.
 */
export function useWatchedLinks(changes: number, onChanged: () => void) {
  const [watchedIds, setWatchedIds] = useState<ReadonlySet<string> | null>(null)
  const [trouble, setTrouble] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    void (async () => {
      const token = await firebaseAuth().idToken()
      const heard = token ? await listWatching(token) : null
      if (live && heard?.ok) setWatchedIds(new Set(heard.value.map((one) => one.id)))
    })()
    return () => {
      live = false
    }
  }, [changes])

  const toggleWatch = (id: string) => {
    const isWatched = watchedIds?.has(id) === true
    void (async () => {
      const token = await firebaseAuth().idToken()
      const done = token ? await (isWatched ? unwatchTeam : watchTeam)(id, token) : null
      setTrouble(done === null ? 'Sign in again to watch a system.' : done.ok ? null : shareRefusalReason(done.reason, 'open'))
      if (!done?.ok) return
      setWatchedIds((ids) => new Set(isWatched ? [...(ids ?? [])].filter((one) => one !== id) : [...(ids ?? []), id]))
      onChanged()
    })()
  }

  return { watchedIds, toggleWatch, trouble }
}
