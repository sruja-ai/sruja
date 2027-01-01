import { continuousRevision } from '../model/mergePlanProgress.ts'
import { InvalidAccountPlan, MissingAccountPlan, openPlan, syncPlan, type AccountPlan } from './accountPlans.ts'
import { readDesign, writeDesign, type DesignEdit } from './offlineDesigns.ts'
import { notifyQueue, progressScope, queueKey } from './progressJournal.ts'
import { firebaseAuth } from './firebaseAuth.ts'
import { retainRevisions, type PlanBundle } from './planBundle.ts'

export function designAcknowledged(edit: DesignEdit, remote: AccountPlan) {
  const expected = edit.bundle.history[0]!
  return !remote.fromDevice && remote.info.id === edit.id && remote.bundle.history.some(row =>
    row.id === expected.id && row.current === expected.current && row.target === expected.target)
}

// Another tab can drain a queued undo without adding a history row. Verify
// absence in storage, not just the asynchronously refreshed queue in the UI.
export async function drainedDesign(uid: string, edit: DesignEdit, plan: AccountPlan) {
  const scope = progressScope(uid)
  const [head, base] = edit.bundle.history
  if (!head || !base || plan.fromDevice || plan.info.id !== edit.id) return false
  const undo = head.current === base.current && head.target === base.target && continuousRevision(plan.bundle.history, base)
  if (!undo && !designAcknowledged(edit, plan)) return false
  const queued = await readDesign(scope, edit.id)
  return !queued && firebaseAuth().current()?.uid === uid && progressScope(uid) === scope
}

export function designConflict(edit: DesignEdit, remote: PlanBundle) {
  const base = edit.bundle.history[1]!
  return !continuousRevision(remote.history, base)
}

/** Only an explicitly saved design may replace a diagram. Keep account history and
 * intervening status reports, and never promote a cached plan to an account plan. */
export function nextDesign(edit: DesignEdit, remote: AccountPlan): PlanBundle | undefined {
  const head = edit.bundle.history[0]!
  if (remote.info.id !== edit.id || designConflict(edit, remote.bundle)) return
  const base = edit.bundle.history[1]!
  // Undo may restore the exact pre-sync design. Acknowledge it without
  // adding a revision or resetting progress in the account.
  if (head.current === base.current && head.target === base.target) return remote.bundle
  const fullRestore = typeof edit.restoreId === 'string'
  const next = retainRevisions({
    current: !fullRestore && head.current === base.current ? remote.bundle.current : edit.bundle.current,
    target: !fullRestore && head.target === base.target ? remote.bundle.target : edit.bundle.target,
    history: [head, ...remote.bundle.history],
  }, remote.bundle)
  // A status-only update can consume the space needed for a recovery copy
  // between confirmation and upload. Keep the restore queued in that case.
  if (edit.restoreId && !next.revisions?.some(row => row.id === remote.bundle.history[0]!.id)) return
  return next
}

// Keep account data inside the sync module, off the global DOM event bus.
const subscribers = new Set<(scope: string, plan: AccountPlan, token: string) => void>()
export function onDesignSaved(accept: (scope: string, plan: AccountPlan, token: string) => void) {
  subscribers.add(accept)
  return () => subscribers.delete(accept)
}

const held = new Set<string>()
const sending = new Map<string, Promise<'saved' | 'review' | 'retry'>>()

export function holdDesign(scope: string, id: string) {
  const key = queueKey(scope, id)
  held.add(key)
  return () => {
    held.delete(key)
    window.dispatchEvent(new Event('sruja-resume-progress'))
  }
}

export const activeSend = (scope: string, id: string) => sending.get(queueKey(scope, id))

export async function sendDesign(uid: string, edit: DesignEdit) {
  const key = queueKey(progressScope(uid), edit.id)
  if (held.has(key) || sending.has(key)) return 'retry'
  const work = transmit(uid, edit)
  sending.set(key, work)
  try {
    return await work
  } finally {
    sending.delete(key)
  }
}

/** A lost response is acknowledged by revision id. A competing design needs a human decision. */
async function transmit(uid: string, edit: DesignEdit): Promise<'saved' | 'review' | 'retry'> {
  const scope = progressScope(uid)
  try {
    const remote = await openPlan(uid, edit.id)
    let saved = remote
    if (firebaseAuth().current()?.uid !== uid || progressScope(uid) !== scope) return 'retry'
    if ((await readDesign(scope, edit.id))?.token !== edit.token) return 'retry'
    if (!designAcknowledged(edit, remote)) {
      const next = nextDesign(edit, remote)
      if (!next) return 'review'
      if (next !== remote.bundle) saved = await syncPlan(uid, next, remote.info)
    }
    if (!await writeDesign(scope, edit.id, edit.token, null)) return 'retry'
    notifyQueue()
    for (const accept of subscribers) accept(scope, saved, edit.token)
    return 'saved'
  } catch (reason) {
    return reason instanceof MissingAccountPlan || reason instanceof InvalidAccountPlan ? 'review' : 'retry'
  }
}
