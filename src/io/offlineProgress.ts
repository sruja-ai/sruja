import { isRecord } from '../model/guards.ts'
import type { ImplementationItem } from '../model/implementationProgress.ts'
import { localHistoryTransaction } from './localVersions.ts'
import { validPlans, type PlanSnapshot } from './targetHistory.ts'

/** Only the baseline and edited statuses are needed. No drawing or sign-in credentials. */
export type OfflineProgress = {
  id: string
  token: string
  at: number
  version: string
  base: PlanSnapshot
  items: ImplementationItem[]
  attempted?: string
}

const prefix = 'offlineProgress'
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value)
const only = (value: object, keys: string[]) => Object.keys(value).every(key => keys.includes(key))

function itemFields(items: ImplementationItem[]) {
  const keys = Object.keys(items)
  return keys.length === items.length && keys.every((key, i) => key === String(i)) &&
    items.every(item => only(item, ['key', 'item', 'status']))
}

export function validOfflineProgress(value: unknown): value is OfflineProgress {
  if (!isRecord(value) || !only(value, ['id', 'token', 'at', 'version', 'base', 'items', 'attempted']) ||
    !uuid(value.id) || !uuid(value.token) || !uuid(value.version) ||
    (value.attempted !== undefined && !uuid(value.attempted)) || !isRecord(value.base) ||
    !only(value.base, ['id', 'at', 'current', 'target', 'items'])) return false

  const rows = [value.base, { ...value.base, at: value.at, items: value.items }]
  if (!validPlans(rows)) return false
  const before = rows[0]!.items
  const after = rows[1]!.items
  if (before.length !== after.length || !itemFields(before) || !itemFields(after)) return false
  const keys = new Set(before.map(row => row.key))
  return after.every(row => keys.has(row.key))
}

function checkScope(scope: string) {
  if (typeof scope !== 'string' || !scope.trim()) throw new Error('Missing account scope')
}

export async function queuedProgress(scope: string, unreadable?: () => void): Promise<OfflineProgress[]> {
  checkScope(scope)
  return localHistoryTransaction<OfflineProgress[]>('readonly', (store, result) => {
    const rows: OfflineProgress[] = []
    const request = store.openCursor(IDBKeyRange.bound([prefix, scope], [prefix, scope, []]))
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return result(rows)
      const { key, value } = cursor
      if (!Array.isArray(key) || key.length !== 3 || !validOfflineProgress(value) || value.id !== key[2]) {
        // One unreadable plan must never prevent recovery of unrelated edits.
        unreadable?.()
      } else rows.push(value)
      cursor.continue()
    }
  })
}

export async function readProgress(scope: string, id: string): Promise<OfflineProgress | undefined> {
  checkScope(scope)
  if (!uuid(id)) throw new Error('Invalid plan ID')
  return localHistoryTransaction<OfflineProgress | undefined>('readonly', (store, result) => {
    const request = store.openCursor([prefix, scope, id])
    request.onsuccess = () => {
      if (!request.result) return result(undefined)
      const value: unknown = request.result.value
      if (!validOfflineProgress(value) || value.id !== id) return store.transaction.abort()
      result(value)
    }
  })
}

/** A late acknowledgement can remove only its own checkpoint. Read and compare inside the write transaction. */
export async function writeProgress(scope: string, id: string, expected: string | undefined, next: OfflineProgress | null): Promise<boolean> {
  checkScope(scope)
  const row = structuredClone(next)
  if (!uuid(id) || (expected !== undefined && !uuid(expected)) ||
    (row !== null && (!validOfflineProgress(row) || row.id !== id || row.token === expected))) {
    throw new Error('Invalid offline progress')
  }
  return localHistoryTransaction<boolean>('readwrite', (store, result) => {
    const key = [prefix, scope, id]
    const request = store.openCursor(key)
    request.onsuccess = () => {
      const cursor = request.result
      const current: unknown = cursor?.value
      if (cursor && (!validOfflineProgress(current) || current.id !== id)) return store.transaction.abort()
      if ((cursor ? cursor.value.token : undefined) !== expected) return result(false)
      if (row) store.put(row, key)
      else store.delete(key)
      result(true)
    }
  })
}
