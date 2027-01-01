import { useEffect, useState } from 'react'
import type { Model } from '../model/types.ts'
import type { ImplementationItem } from '../model/implementationProgress.ts'
import { draftRevision } from '../io/proposedChange.ts'
import { PlanConflict, targetHistory, type PlanPair, type PlanRevision, type PlanSnapshot } from '../io/targetHistory.ts'

export function useTargetHistory(pair: PlanPair | undefined, current: Model, target: Model, onSaved?: () => void) {
  const currentId = pair?.currentId
  const targetId = pair?.targetId
  const [record, setRecord] = useState<{ revision: PlanRevision; history: PlanSnapshot[]; current: Model; target: Model }>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    if (!currentId || !targetId) return
    let active = true
    void Promise.all([draftRevision(current), draftRevision(target), targetHistory({ currentId, targetId })])
      .then(([a, b, history]) => {
        if (active) setRecord({ revision: { current: a, target: b }, history, current, target })
      }).catch(() => {
        if (active) setError('Plan history is unavailable. Copy the plan to keep your work.')
      })
    return () => { active = false }
  }, [currentId, targetId, current, target])

  const ready = record?.current === current && record.target === target
  const history = ready ? record.history : []
  const latest = history[0]
  const stale = !!latest && (latest.current !== record?.revision.current || latest.target !== record.revision.target)

  async function persist(items: ImplementationItem[] | null) {
    if (!pair || !ready || busy) return
    setBusy(true)
    setError('')
    try {
      const entry = items && { ...record.revision, id: crypto.randomUUID(), at: Date.now(), items }
      const next = await targetHistory(pair, { expected: latest?.id, entry })
      setRecord({ ...record, history: next })
      onSaved?.()
      return true
    } catch (reason) {
      setError(reason instanceof PlanConflict
        ? 'This plan changed in another tab. Copy your work and reopen the comparison.'
        : 'Could not update the plan. Check browser storage, then try again.')
      return false
    } finally {
      setBusy(false)
    }
  }
  return { ready, history, latest, stale, busy, error, persist }
}
