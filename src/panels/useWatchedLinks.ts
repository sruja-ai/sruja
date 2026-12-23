import { useEffect, useState } from 'react'
import { listWatching, shareRefusalReason, unwatchTeam, watchTeam } from '../io/share.ts'
import { withToken } from '../io/withToken.ts'

/**
 * Reads which team links the person watches, and starts or ends a watch. The set is null until it is known, and
 * `isUnread` says that reading it came to nothing. It is read again when `changes` goes up or `readAgain` is called, and
 * `onChanged` runs after a watch was changed here.
 */
export function useWatchedLinks(changes: number, onChanged: () => void) {
  const [watchedIds, setWatchedIds] = useState<ReadonlySet<string> | null>(null)
  const [trouble, setTrouble] = useState<string | null>(null)
  const [isUnread, setIsUnread] = useState(false)
  const [reads, setReads] = useState(0)

  useEffect(() => {
    let live = true
    void (async () => {
      const heard = await withToken(listWatching)
      if (!live) return
      setIsUnread(heard?.ok !== true)
      if (heard?.ok) setWatchedIds(new Set(heard.value.map((one) => one.id)))
    })()
    return () => {
      live = false
    }
  }, [changes, reads])

  const toggleWatch = (id: string) => {
    const isWatched = watchedIds?.has(id) === true
    void (async () => {
      const done = await withToken((token) => (isWatched ? unwatchTeam : watchTeam)(id, token))
      setTrouble(done === null ? 'Sign in again to watch a system.' : done.ok ? null : shareRefusalReason(done.reason, 'open'))
      if (!done?.ok) return
      setWatchedIds((ids) => new Set(isWatched ? [...(ids ?? [])].filter((one) => one !== id) : [...(ids ?? []), id]))
      onChanged()
    })()
  }

  return { watchedIds, isUnread, readAgain: () => setReads((n) => n + 1), toggleWatch, trouble }
}
