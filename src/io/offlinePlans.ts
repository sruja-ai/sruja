import { isRecord } from '../model/guards.ts'
import type { AccountPlan, PlanInfo } from './accountPlans.ts'
import { localHistoryTransaction } from './localVersions.ts'
import { decodePlan, encodePlan } from './planBundle.ts'

const prefix = 'offlinePlan'
const uuid = (value: unknown): value is string =>
  typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(value)
type Stored = { info: PlanInfo; text: string }

function checkScope(scope: string) {
  if (typeof scope !== 'string' || !scope.trim()) throw new Error('Missing account scope')
}

function key(scope: string, id: string) {
  checkScope(scope)
  if (!uuid(id)) throw new Error('Invalid plan ID')
  return [prefix, scope, id]
}

function validInfo(value: unknown): value is PlanInfo {
  return isRecord(value) && uuid(value.id) && uuid(value.version)
    && typeof value.name === 'string' && !!value.name.trim() && value.name.length <= 160
    && typeof value.at === 'number' && Number.isSafeInteger(value.at) && value.at >= 0 && value.at <= 8640000000000000
}

function validRecord(value: unknown, id: unknown): value is Stored {
  return isRecord(value) && Object.keys(value).length === 2 && typeof value.text === 'string'
    && validInfo(value.info) && Object.keys(value.info).length === 4 && value.info.id === id
}

async function prepare(plan: AccountPlan): Promise<Stored> {
  if (!validInfo(plan.info)) throw new Error('Invalid plan details')
  const { id, version, name, at } = plan.info
  return { info: { id, version, name, at }, text: await encodePlan(plan.bundle) }
}

/** List summaries without decoding every drawing. A damaged record cannot hide other copies. */
export async function cachedPlans(scope: string): Promise<PlanInfo[]> {
  checkScope(scope)
  return localHistoryTransaction<PlanInfo[]>('readonly', (store, result) => {
    const infos: PlanInfo[] = []
    const read = store.openCursor(IDBKeyRange.bound([prefix, scope], [prefix, scope, []]))
    read.onsuccess = () => {
      const cursor = read.result
      if (!cursor) return result(infos.sort((a, b) => b.at - a.at))
      if (Array.isArray(cursor.key) && cursor.key.length === 3 && validRecord(cursor.value, cursor.key[2])) {
        infos.push(cursor.value.info)
      }
      cursor.continue()
    }
  })
}

export async function cachedPlan(scope: string, id: string): Promise<AccountPlan | undefined> {
  const address = key(scope, id)
  const row = await localHistoryTransaction<unknown>('readonly', (store, result) => {
    const read = store.get(address)
    read.onsuccess = () => result(read.result)
  })
  if (row === undefined) return undefined
  if (!validRecord(row, id)) throw new Error('Invalid offline plan')
  return { info: row.info, bundle: await decodePlan(row.text) }
}

/** Only an explicit opt-in can create an offline copy. */
export async function keepPlan(scope: string, plan: AccountPlan): Promise<void> {
  checkScope(scope)
  const row = await prepare(plan)
  await localHistoryTransaction<void>('readwrite', store => {
    store.put(row, key(scope, row.info.id))
  })
}

/** Compare and replace in one transaction. A delayed refresh must respect removal and intervening saves. */
export async function refreshCachedPlan(scope: string, plan: AccountPlan, expectedVersion: string): Promise<boolean> {
  checkScope(scope)
  if (!uuid(expectedVersion)) throw new Error('Invalid plan version')
  const row = await prepare(plan)
  const address = key(scope, row.info.id)
  return localHistoryTransaction<boolean>('readwrite', (store, result) => {
    const read = store.get(address)
    read.onsuccess = () => {
      const current: unknown = read.result
      if (!validRecord(current, row.info.id) || current.info.version !== expectedVersion) return result(false)
      store.put(row, address)
      result(true)
    }
  })
}

/** The offline copy and pending status edits have independent lifetimes. */
export async function forgetCachedPlan(scope: string, id: string): Promise<void> {
  const address = key(scope, id)
  await localHistoryTransaction<void>('readwrite', store => {
    store.delete(address)
  })
}
