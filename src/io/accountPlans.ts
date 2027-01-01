import { continuousRevision } from '../model/mergePlanProgress.ts'
import { isRecord } from '../model/guards.ts'
import { cachedPlans, forgetCachedPlan, refreshCachedPlan } from './offlinePlans.ts'
import { progressScope } from './progressJournal.ts'
import { firebaseAuth } from './firebaseAuth.ts'
import { askShareServiceFor, sharingOn, WAIT_READ, WAIT_SEND } from './shareRequest.ts'
import { decodePlan, encodePlan, retainRevisions, type PlanBundle } from './planBundle.ts'

export type PlanInfo = { id: string; version: string; name: string; at: number }
export type AccountPlan = { info: PlanInfo; bundle: PlanBundle; fromDevice?: true }

export class InvalidAccountPlan extends Error {}
export class StaleAccountPlan extends Error {}
export class MissingAccountPlan extends Error {}

const invalid = 'This account plan could not be read. Your local plans are unchanged.'
const switched = 'The signed-in account changed. Reopen the comparison.'
const conflict = 'Another device changed this plan. Copy your edits, then reopen the account plan.'
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/

function info(value: unknown): PlanInfo {
  if (!isRecord(value) || typeof value.id !== 'string' || !uuid.test(value.id)
    || typeof value.version !== 'string' || !value.version || typeof value.name !== 'string'
    || typeof value.at !== 'number' || !Number.isFinite(value.at)) throw new Error(invalid)
  return { id: value.id, version: value.version, name: value.name, at: value.at }
}

// The fetch timeout ends at headers. Cancel the stream too if a body stalls,
// so a reconnect can retry without leaving another active download behind.
async function readReply(reply: Response): Promise<unknown> {
  if (!reply.body) return null
  const reader = reply.body.getReader()
  let stalled = false
  const timer = setTimeout(() => {
    stalled = true
    void reader.cancel().catch(() => {})
  }, WAIT_READ)
  try {
    const decoder = new TextDecoder()
    let text = ''
    while (true) {
      const chunk = await reader.read()
      if (stalled) throw new Error('Sync timed out. Check your connection and retry.')
      if (chunk.done) break
      text += decoder.decode(chunk.value, { stream: true })
    }
    try { return JSON.parse(text + decoder.decode()) } catch { return null }
  } finally {
    clearTimeout(timer)
    reader.releaseLock()
  }
}

async function request(uid: string, id = '', method = 'GET', data?: object): Promise<unknown> {
  const auth = firebaseAuth()
  const check = () => {
    if (auth.current()?.uid !== uid) throw new Error(switched)
  }
  check()
  if (!sharingOn() || (id && !uuid.test(id))) throw new Error(invalid)
  const token = await auth.idToken().catch(() => null)
  check()
  if (!token) throw new Error('Sign in again to sync plans.')
  const reply = await askShareServiceFor(id ? '/plans/' + id : '/plans', {
    method, cache: 'no-store', redirect: 'error', credentials: 'omit',
    headers: { Authorization: 'Bearer ' + token, ...(data && { 'Content-Type': 'application/json' }) },
    body: data && JSON.stringify(data),
  }, data ? WAIT_SEND : WAIT_READ)
  check()
  if (typeof reply === 'string') throw new Error('No reply. Check your connection and reopen account plans before retrying.')
  const value = await readReply(reply)
  check()
  if (reply.status === 409) {
    if (isRecord(value) && value.error === 'full') throw new Error('Account plan limit reached. Remove a plan before adding another.')
    throw new StaleAccountPlan(conflict)
  }
  if (reply.status === 429) throw new Error('Sync paused. Wait a minute before trying again.')
  if (reply.status === 401 || reply.status === 403) throw new Error('Sign in again to access account plans.')
  if (reply.status === 404 && id && method === 'GET' && isRecord(value) && value.error === 'none') throw new MissingAccountPlan('This plan is unavailable. Reopen account plans.')
  if (!reply.ok) throw new Error('Could not sync. Check your account plans before retrying.')
  return value
}

export async function listPlans(uid: string) {
  const result = await request(uid)
  if (!isRecord(result) || !Array.isArray(result.plans)) throw new Error(invalid)
  return result.plans.map(info).sort((a, b) => b.at - a.at)
}

async function cachedVersion(scope: string, id: string) {
  return (await cachedPlans(scope).catch(() => [])).find(row => row.id === id)?.version
}

export async function openPlan(uid: string, id: string): Promise<AccountPlan> {
  const scope = progressScope(uid)
  const previous = await cachedVersion(scope, id)
  const result = await request(uid, id).catch(async reason => {
    if (reason instanceof MissingAccountPlan && previous) await forgetCachedPlan(scope, id).catch(() => {})
    throw reason
  })
  const meta = info(result)
  if (meta.id !== id || !isRecord(result) || typeof result.text !== 'string') throw new Error(invalid)
  const bundle = await decodePlan(result.text).catch(() => { throw new InvalidAccountPlan(invalid) })
  const plan = { info: meta, bundle }
  if (previous && previous !== meta.version) await refreshCachedPlan(scope, plan, previous).catch(() => false)
  return plan
}

export async function syncPlan(uid: string, bundle: PlanBundle, previous?: PlanInfo): Promise<AccountPlan> {
  bundle = retainRevisions(bundle)
  const text = await encodePlan(bundle).catch(() => {
    throw new InvalidAccountPlan('Only supported plans up to 700 KB can sync. Copy the plan to keep your edits.')
  })
  const id = previous?.id ?? crypto.randomUUID()
  const scope = progressScope(uid)
  const cached = previous && await cachedVersion(scope, id)
  const name = (bundle.current.name + ' → ' + bundle.target.name).slice(0, 160)
  const meta = info(await request(uid, id, 'PUT', { name, text, version: previous?.version ?? null }))
  if (meta.id !== id || previous?.version === meta.version) throw new Error(invalid)
  const plan = { info: meta, bundle }
  if (cached) await refreshCachedPlan(scope, plan, cached).catch(() => false)
  return plan
}

export async function removePlan(uid: string, plan: PlanInfo) {
  const result = await request(uid, plan.id, 'DELETE', { version: plan.version })
  if (!isRecord(result) || result.ok !== true) throw new Error(invalid)
  try {
    await forgetCachedPlan(progressScope(uid), plan.id)
  } catch {
    return 'Removed from your account. Check this device for a remaining offline copy.'
  }
  return undefined
}

/** A local save can advance its own branch, never replace unrelated or independently revised drawings. */
export function advancePlan(local: PlanBundle, remote: PlanBundle): PlanBundle {
  const head = remote.history[0]!
  const common = local.history.findIndex(row => remote.history.some(saved => saved.id === row.id))
  if (common < 0) throw new Error('These plans have no shared save. Choose the original plan or create a new one.')
  if (common === 0) throw new Error('No newer local save. Open the account plan for the latest progress.')
  const base = local.history[common]!
  const same = (a: typeof head, b: typeof head) => a.current === b.current && a.target === b.target
  if (!continuousRevision(remote.history, base) || (head.id !== base.id && same(head, local.history[0]!))) throw new Error(conflict)
  // When only the local drawings advanced, retain intervening account progress under its original revision.
  const additions = local.history.slice(0, common)
  if (head.id !== base.id && additions.some(row => same(row, head))) {
    throw new Error('Both copies have progress edits. Keep them separate by creating a new account plan.')
  }
  return retainRevisions({ ...local, history: [...additions, ...remote.history] }, remote)
}

export async function updatePlan(uid: string, local: PlanBundle, selected: PlanInfo) {
  const previous = await openPlan(uid, selected.id)
  if (previous.info.version !== selected.version) throw new Error(conflict)
  return syncPlan(uid, advancePlan(local, previous.bundle), previous.info)
}
