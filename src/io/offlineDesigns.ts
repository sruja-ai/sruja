import { isRecord } from '../model/guards.ts'
import type { PlanInfo } from './accountPlans.ts'
import { localHistoryTransaction } from './localVersions.ts'
import { decodePlan, encodePlan, type PlanBundle } from './planBundle.ts'

/** Retain the account version that the edit started from, independently of the refreshed offline copy. */
export type DesignEdit = { id: string; token: string; base: PlanInfo; bundle: PlanBundle; restoreId?: string | { source: string; side: 'current' | 'target' | 'both' } }

const prefix = 'offlineDesign'
const uuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(value)
const invalid = 'Invalid offline design'

function checkScope(scope: string) {
  if (typeof scope !== 'string' || !scope.trim()) throw new Error('Missing account scope')
}

function address(scope: string, id: string) {
  checkScope(scope)
  if (!uuid(id)) throw new Error('Invalid plan ID')
  return [prefix, scope, id]
}

function validBase(base: unknown, id: string): base is PlanInfo {
  return isRecord(base) && Object.keys(base).length === 4 && base.id === id && uuid(base.version)
    && typeof base.name === 'string' && !!base.name.trim() && base.name.length <= 160
    && typeof base.at === 'number' && Number.isSafeInteger(base.at) && base.at >= 0 && base.at <= 8640000000000000
}

// A full restore includes both names. A selection must change exactly the
// declared sides and retain a recovery copy of the head it replaced.
function validRestore(bundle: PlanBundle, restoreId: unknown): restoreId is DesignEdit['restoreId'] {
  if (restoreId === undefined) return true
  const [head, base] = bundle.history
  if (!head || !base || !bundle.revisions?.some(row => row.id === base.id)) return false
  if (isRecord(restoreId)) {
    const { side, source } = restoreId
    const current = head.current !== base.current
    const target = head.target !== base.target
    if (!current && !target) return false
    const scope = current && target ? 'both' : current ? 'current' : 'target'
    return Object.keys(restoreId).length === 2 && scope === side && bundle.history.slice(2).some(row => row.id === source)
  }
  return bundle.history.slice(2).some(row => row.id === restoreId && row.current === head.current && row.target === head.target)
}

async function unpack(id: string, value: unknown): Promise<DesignEdit> {
  if (typeof value !== 'string') throw new Error(invalid)
  const row: unknown = JSON.parse(value)
  if (!isRecord(row) || Object.keys(row).length !== ('restoreId' in row ? 4 : 3) || !uuid(row.token)
    || !validBase(row.base, id) || typeof row.text !== 'string') throw new Error(invalid)
  const bundle = await decodePlan(row.text)
  if (bundle.history.length < 2 || !validRestore(bundle, row.restoreId)) throw new Error(invalid)
  return { id, token: row.token, base: row.base, bundle, ...(row.restoreId !== undefined && { restoreId: row.restoreId }) }
}

function stored(key: string[]) {
  return localHistoryTransaction<unknown>('readonly', (store, result) => {
    const request = store.openCursor(key)
    request.onsuccess = () => result(request.result ? request.result.value ?? null : undefined)
  })
}

export async function readDesign(scope: string, id: string): Promise<DesignEdit | undefined> {
  const value = await stored(address(scope, id))
  return value === undefined ? undefined : unpack(id, value)
}

export async function queuedDesigns(scope: string, unreadable?: () => void): Promise<DesignEdit[]> {
  checkScope(scope)
  const rows = await localHistoryTransaction<[unknown, unknown][]>('readonly', (store, result) => {
    const entries: [unknown, unknown][] = []
    const request = store.openCursor(IDBKeyRange.bound([prefix, scope], [prefix, scope, []]))
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return result(entries)
      const key = cursor.key
      entries.push([Array.isArray(key) && key.length === 3 && key[2], cursor.value])
      cursor.continue()
    }
  })
  const edits: DesignEdit[] = []
  for (const [id, value] of rows) {
    try {
      if (!uuid(id)) throw new Error(invalid)
      edits.push(await unpack(id, value))
    } catch {
      // Quarantine a damaged edit without blocking other plans or deleting the original.
      unreadable?.()
    }
  }
  return edits
}

/** Validate asynchronously outside IndexedDB, then compare the exact validated bytes inside the write transaction. */
export async function writeDesign(scope: string, id: string, expectedToken: string | undefined, next: DesignEdit | null): Promise<boolean> {
  const key = address(scope, id)
  const row = structuredClone(next)
  if ((expectedToken !== undefined && !uuid(expectedToken)) || (row !== null && (
    row.id !== id || !uuid(row.token) || row.token === expectedToken || !validBase(row.base, id)
    || row.bundle.history.length < 2 || !validRestore(row.bundle, row.restoreId)))) throw new Error(invalid)
  const replacement = row && JSON.stringify({ token: row.token, base: row.base, restoreId: row.restoreId, text: await encodePlan(row.bundle) })
  const previous = await stored(key)
  const current = previous === undefined ? undefined : await unpack(id, previous)
  if (current?.token !== expectedToken) return false
  return localHistoryTransaction<boolean>('readwrite', (store, result) => {
    const request = store.openCursor(key)
    request.onsuccess = () => {
      const cursor = request.result
      const latest: unknown = cursor ? cursor.value ?? null : undefined
      if (latest !== previous) return result(false)
      if (replacement) store.put(replacement, key)
      else store.delete(key)
      result(true)
    }
  })
}
