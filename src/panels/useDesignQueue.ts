import { useEffect, useState } from 'react'
import { queuedDesigns, type DesignEdit } from '../io/offlineDesigns.ts'
import { progressScope, queueEvent } from '../io/progressJournal.ts'

export function useDesignQueue(uid: string) {
  const [state, setState] = useState<{ scope: string; edits: DesignEdit[]; problem?: string }>()
  const scope = progressScope(uid)
  useEffect(() => {
    if (!uid) return
    let generation = 0
    function read() {
      const stamp = ++generation
      let problem: string | undefined
      void queuedDesigns(scope, () => { problem = 'Some diagram edits could not be read. They remain on this device.' }).then(edits => {
        if (stamp === generation) setState({ scope, edits, problem })
      }).catch(() => {
        if (stamp === generation) setState({ scope, edits: [], problem: 'Could not read pending diagram edits on this device.' })
      })
    }
    read()
    window.addEventListener('focus', read)
    window.addEventListener(queueEvent, read)
    return () => {
      generation++
      window.removeEventListener('focus', read)
      window.removeEventListener(queueEvent, read)
    }
  }, [uid, scope])
  return state?.scope === scope ? state : undefined
}
