import { queuedDesigns } from './offlineDesigns.ts'
import { sendDesign } from './designSync.ts'
import { cachedPlans } from './offlinePlans.ts'
import { firebaseAuth } from './firebaseAuth.ts'
import { MissingAccountPlan, openPlan } from './accountPlans.ts'
import { openProgress, progressScope, queueKey } from './progressJournal.ts'
import { queuedProgress } from './offlineProgress.ts'
import { ProgressSync } from './progressSync.ts'

const running = new Set<string>()

/** Fetch the authoritative drawings first. Only explicitly queued diagram edits can change drawings. */
export async function resumeProgress(uid: string, mode: 'editor' | 'background' | 'defer' = 'editor') {
  const scope = progressScope(uid)
  if (running.has(scope)) return true
  let again = false
  running.add(scope)
  try {
    const current = () => firebaseAuth().current()?.uid === uid && progressScope(uid) === scope
    const permitted = mode !== 'editor' ? new Set((await cachedPlans(scope)).map(plan => plan.id)) : null
    for (const row of await queuedProgress(scope)) {
      if (permitted && !permitted.has(row.id)) continue
      if (!current()) break
      if (mode === 'defer' || !navigator.onLine) return true
      const key = queueKey(scope, row.id)
      if (openProgress.has(key)) continue
      try {
        const plan = await openPlan(uid, row.id)
        if (!current() || openProgress.has(key)) continue
        const sync = await ProgressSync.restore(uid, plan, row)
        if (current() && !openProgress.has(key)) {
          await sync.save()
          const result = sync.read()
          if (result.error && !result.invalid && !result.removed && !result.storageError) again = true
        }
      } catch (reason) {
        if (!(reason instanceof MissingAccountPlan)) again = true
        // Retain disconnected, removed and unsupported plans for recovery in Current vs target.
      }
    }
    for (const edit of await queuedDesigns(scope)) {
      if (permitted && !permitted.has(edit.id)) continue
      if (!current()) break
      if (mode === 'defer' || !navigator.onLine) return true
      if (await sendDesign(uid, edit) === 'retry') again = true
    }
    return again
  } finally {
    running.delete(scope)
  }
}
