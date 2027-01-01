import { InvalidAccountPlan, MissingAccountPlan, openPlan, syncPlan, type AccountPlan } from './accountPlans.ts'
import { readDesign, writeDesign, type DesignEdit } from './offlineDesigns.ts'
import { notifyQueue, progressScope } from './progressJournal.ts'
import { firebaseAuth } from './firebaseAuth.ts'
import type { PlanBundle } from './planBundle.ts'

export function designConflict(edit: DesignEdit, remote: PlanBundle) {
  const base = edit.bundle.history[1]!
  const head = remote.history[0]!
  return head.current !== base.current || head.target !== base.target ||
    !remote.history.some(row => row.id === base.id && row.current === base.current && row.target === base.target)
}

/** Only an explicitly saved design may replace a diagram. Keep account history and
 * intervening status reports, and never promote a cached plan to an account plan. */
export function nextDesign(edit: DesignEdit, remote: AccountPlan): PlanBundle | undefined {
  const head = edit.bundle.history[0]!
  if (remote.info.id !== edit.id || designConflict(edit, remote.bundle)) return
  const base = edit.bundle.history[1]!
  return {
    current: head.current === base.current ? remote.bundle.current : edit.bundle.current,
    target: head.target === base.target ? remote.bundle.target : edit.bundle.target,
    history: [head, ...remote.bundle.history],
  }
}

/** A lost response is acknowledged by revision id. A competing design needs a human decision. */
export async function sendDesign(uid: string, edit: DesignEdit): Promise<'saved' | 'review' | 'retry'> {
  const scope = progressScope(uid)
  try {
    const remote = await openPlan(uid, edit.id)
    if (firebaseAuth().current()?.uid !== uid || progressScope(uid) !== scope) return 'retry'
    if ((await readDesign(scope, edit.id))?.token !== edit.token) return 'retry'
    const head = edit.bundle.history[0]!
    if (!remote.bundle.history.some(row => row.id === head.id && row.current === head.current && row.target === head.target)) {
      const next = nextDesign(edit, remote)
      if (!next) return 'review'
      await syncPlan(uid, next, remote.info)
    }
    if (!await writeDesign(scope, edit.id, edit.token, null)) return 'retry'
    notifyQueue()
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('sruja-design-synced'))
    return 'saved'
  } catch (reason) {
    return reason instanceof MissingAccountPlan || reason instanceof InvalidAccountPlan ? 'review' : 'retry'
  }
}
