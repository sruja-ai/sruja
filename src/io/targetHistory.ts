import { isRecord } from '../model/guards.ts'
import { implementationStatuses, type ImplementationItem } from '../model/implementationProgress.ts'
import { localHistoryTransaction } from './localVersions.ts'

export type PlanPair = { currentId: string; targetId: string }
export type PlanRevision = { current: string; target: string }
export type PlanSnapshot = PlanRevision & {
  id: string
  at: number
  items: ImplementationItem[]
}

function validItem(item: unknown): item is ImplementationItem {
  return isRecord(item) && typeof item.key === 'string' && !!item.key && typeof item.item === 'string'
    && (item.status === '' || implementationStatuses.some(status => status === item.status))
}

function validRevision(value: unknown) {
  return typeof value === 'string' && /^sha256:[a-f0-9]{64}$/.test(value)
}

export function validPlans(value: unknown): value is PlanSnapshot[] {
  return Array.isArray(value) && value.every(row => isRecord(row)
    && typeof row.id === 'string' && !!row.id && typeof row.at === 'number' && Number.isFinite(new Date(row.at).getTime())
    && validRevision(row.current) && validRevision(row.target) && Array.isArray(row.items) && row.items.every(validItem)
    && new Set(row.items.map(item => item.key)).size === row.items.length)
}

/** A selection alone is never a saved plan. Read just the keys, never another pair's labels. */
export function savedPairs(id: string) {
  return localHistoryTransaction<PlanPair[]>('readonly', (store, result) => {
    const keys = store.getAllKeys(IDBKeyRange.bound(['plan'], ['plan', []]))
    keys.onsuccess = () => result(keys.result.flatMap(key => {
      if (!Array.isArray(key) || key.length !== 3) return []
      const [, currentId, targetId] = key
      return typeof currentId === 'string' && typeof targetId === 'string' && (currentId === id || targetId === id)
        ? [{ currentId, targetId }] : []
    }))
  })
}

export class PlanConflict extends Error {}

export async function targetHistory({ currentId, targetId }: PlanPair, write?: { expected?: string; entry: PlanSnapshot | null }) {
  if (!currentId || !targetId || currentId === targetId || (write?.entry && !validPlans([write.entry]))) throw new Error('Invalid plan')
  const history = await localHistoryTransaction<PlanSnapshot[] | null>(write ? 'readwrite' : 'readonly', (store, result) => {
    const key = ['plan', currentId, targetId]
    const read = store.get(key)
    read.onsuccess = () => {
      const previous: unknown = read.result === undefined ? [] : read.result
      if (!validPlans(previous)) return store.transaction.abort()
      if (!write) return result(previous)
      if (previous[0]?.id !== write.expected) return result(null)
      if (!write.entry) {
        store.delete(key)
        return result([])
      }
      const next = [write.entry, ...previous]
      store.put(next, key)
      result(next)
    }
  })
  if (!history) throw new PlanConflict()
  return history
}
