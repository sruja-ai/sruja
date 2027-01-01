import { requestBackgroundSync } from '../offline/register.ts'
import type { AccountPlan } from './accountPlans.ts'
import type { ImplementationItem } from '../model/implementationProgress.ts'
import { shareServiceAddress } from './shareRequest.ts'
import { writeProgress, type OfflineProgress } from './offlineProgress.ts'

export const progressScope = (uid: string) => JSON.stringify([shareServiceAddress(), uid])
export const queueEvent = 'sruja-progress-queue'
export function notifyQueue() {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(queueEvent))
}

export const openProgress = new Set<string>()
export const queueKey = (scope: string, id: string) => JSON.stringify([scope, id])

/** Serialize rapid selections. Never replace or acknowledge a newer draft from a different tab. */
export class ProgressJournal {
  private token?: string
  private tail = Promise.resolve(true)
  readonly scope: string
  readonly id: string

  constructor(scope: string, id: string, previous?: OfflineProgress) {
    this.scope = scope
    this.id = id
    this.token = previous?.token
  }

  private change(next: OfflineProgress | null) {
    this.tail = this.tail.then(async () => {
      if (!next && !this.token) return true
      const ok = await writeProgress(this.scope, this.id, this.token, next)
      if (ok) {
        this.token = next?.token
        notifyQueue()
        if (next && !navigator.onLine) void requestBackgroundSync()
      }
      return ok
    }).catch(() => false)
    return this.tail
  }

  keep(plan: AccountPlan, items: ImplementationItem[], attempted: string) {
    return this.change({
      id: this.id, version: plan.info.version, base: plan.bundle.history[0]!,
      items, attempted, at: Date.now(), token: crypto.randomUUID(),
    })
  }

  clear() {
    return this.change(null)
  }
}
