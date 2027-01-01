import { onDesignSaved } from './designSync.ts'
import { requestBackgroundSync } from '../offline/register.ts'
import { forgetCachedPlan } from './offlinePlans.ts'
import { readProgress, type OfflineProgress } from './offlineProgress.ts'
import { openProgress, progressScope, ProgressJournal, queueKey } from './progressJournal.ts'
import type { ImplementationItem } from '../model/implementationProgress.ts'
import { continuousRevision, mergePlanProgress } from '../model/mergePlanProgress.ts'
import { listPlans, openPlan, syncPlan, InvalidAccountPlan, MissingAccountPlan, StaleAccountPlan, type AccountPlan } from './accountPlans.ts'

type Merge = Extract<ReturnType<typeof mergePlanProgress>, { kind: 'progress' }>
type Pending = { remote: AccountPlan; merge: Merge | null }
type ProgressView = {
  plan: AccountPlan
  draft?: ImplementationItem[]
  pending?: Pending
  saving?: boolean
  error?: string
  removed?: boolean
  invalid?: boolean
  durable?: boolean
  storageError?: boolean
  earlier?: ImplementationItem[]
  offline?: boolean
}

/** One session per open account plan. A local Library comparison never starts this controller. */
export class ProgressSync {
  private readonly uid: string
  private view: ProgressView
  private listeners = new Set<() => void>()
  private timer?: ReturnType<typeof setTimeout>
  private reading = false
  // A lost response may hide a committed save. Never supersede later edits by replaying it.
  private attempted?: string
  private closed = false
  private journal?: ProgressJournal
  private checkpoint?: Promise<boolean>

  constructor(uid: string, plan: AccountPlan) {
    this.uid = uid
    this.view = { plan }
  }

  /** A cached plan may be viewed offline. A fresh account read supplies the drawings before sync. */
  static async restore(uid: string, plan: AccountPlan, queued?: OfflineProgress) {
    const sync = new ProgressSync(uid, plan)
    const scope = progressScope(uid)
    const id = plan.info.id
    let record = queued
    if (!record) {
      try {
        record = await readProgress(scope, id)
      } catch {
        // The plan can still be read. Do not overwrite an unreadable local queue.
        sync.view = { plan, storageError: true, invalid: true }
        return sync
      }
    }
    sync.journal = new ProgressJournal(scope, id, record)
    if (!record) return sync
    const history = plan.bundle.history
    const before = new Map(record.base.items.map(item => [item.key, item.status]))
    if (record.items.every(item => item.status === before.get(item.key)) ||
      (record.attempted && history.some(row => row.id === record.attempted))) {
      await sync.finish(plan)
      return sync
    }
    const original = history.find(row => row.id === record.base.id)
    const merged = original && continuousRevision(history, record.base)
      ? mergePlanProgress(original, record.items, history[0]!) : undefined
    if (!merged || merged.kind === 'revision') {
      sync.view = { plan, earlier: record.items, durable: true, pending: { remote: plan, merge: null } }
      return sync
    }
    if (merged.conflicts.length) {
      sync.view = { plan, draft: merged.items, durable: true, pending: { remote: plan, merge: merged } }
      return sync
    }
    sync.view = { plan, draft: merged.items, durable: true }
    if (record.version === plan.info.version) sync.attempted = record.attempted
    return sync
  }

  private keep(plan: AccountPlan, items: ImplementationItem[]) {
    if (!this.journal) return
    this.attempted ??= crypto.randomUUID()
    const checkpoint = this.journal.keep(plan, items, this.attempted)
    this.checkpoint = checkpoint
    void checkpoint.then(ok => {
      if (this.checkpoint === checkpoint && this.view.draft === items) {
        this.set({ ...this.view, durable: ok, storageError: !ok })
      }
    })
  }

  private async revert(plan: AccountPlan, draft: ImplementationItem[]) {
    this.set({ plan, draft, saving: true })
    // Replace a previous queued edit before deletion. An interrupted cleanup now leaves a no-op for replay.
    this.keep(plan, draft)
    if (!await this.checkpoint) {
      this.set({ plan, draft, storageError: true, error: 'Could not store the reversal.' })
      return
    }
    await this.finish(plan)
  }

  private async finish(plan: AccountPlan) {
    this.attempted = undefined
    this.checkpoint = undefined
    if (this.journal && !await this.journal.clear()) {
      this.set({ plan, storageError: true })
      return
    }
    this.set({ plan })
  }

  read = () => this.view
  subscribe = (listen: () => void) => {
    this.listeners.add(listen)
    return () => { this.listeners.delete(listen) }
  }
  private set(next: ProgressView) {
    if (this.closed) return
    this.view = next
    this.listeners.forEach(listener => listener())
  }

  start = () => {
    this.closed = false
    const key = queueKey(progressScope(this.uid), this.view.plan.info.id)
    openProgress.add(key)
    if (this.view.plan.fromDevice && navigator.onLine && !this.view.draft) void this.refresh()
    if (this.view.draft && !this.view.pending) this.timer = setTimeout(() => void this.save(), 1000)
    const refresh = () => {
      if (!document.hidden && navigator.onLine) void this.refresh()
    }
    const reconnect = () => {
      if (this.view.draft || !document.hidden) void this.refresh()
    }
    const leaving = () => {
      if (this.view.draft && this.view.durable && !this.view.pending) void requestBackgroundSync()
    }
    const preventLoss = (event: BeforeUnloadEvent) => {
      if (this.view.draft && !this.view.durable) {
        event.preventDefault()
        event.returnValue = true
      }
    }
    const poll = setInterval(refresh, 20_000)
    const unsubscribe = onDesignSaved((scope, saved) => {
      if (scope !== this.journal?.scope || saved.info.id !== this.view.plan.info.id) return
      if (!this.view.draft && !this.view.pending && !this.view.saving) this.set({ plan: saved })
    })
    window.addEventListener('focus', refresh)
    window.addEventListener('online', reconnect)
    window.addEventListener('pagehide', leaving)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('beforeunload', preventLoss)
    return () => {
      this.closed = true
      openProgress.delete(key)
      if (this.view.draft && !this.view.invalid && !this.view.pending && !this.view.removed) {
        void requestBackgroundSync()
        window.dispatchEvent(new Event('sruja-resume-progress'))
      }
      clearTimeout(this.timer)
      clearInterval(poll)
      unsubscribe()
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', reconnect)
      window.removeEventListener('pagehide', leaving)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('beforeunload', preventLoss)
    }
  }

  edit = (key: string, status: string) => {
    const { plan, draft, saving, pending, removed } = this.view
    if (saving || pending || removed || this.view.invalid || this.closed || (draft && this.view.error && !this.view.offline)) return
    const base = plan.bundle.history[0]!.items
    const items = (draft ?? base).map(item => item.key === key ? { ...item, status } : item)
    clearTimeout(this.timer)
    this.attempted = undefined
    if (items.every((item, i) => item.status === base[i]!.status)) {
      if (!this.journal) return this.set({ plan })
      void this.revert(plan, items)
      return
    }
    this.set({ plan, draft: items })
    this.keep(plan, items)
    this.timer = setTimeout(() => { void this.save() }, 1000)
  }

  async refresh() {
    const initial = this.view
    if (this.closed || initial.saving || initial.pending || initial.removed || initial.invalid) return
    if (initial.draft) return this.save()
    if (this.reading) return
    this.reading = true
    try {
      const { id, version } = initial.plan.info
      const remote = (await listPlans(this.uid)).find(plan => plan.id === id)
      if (this.closed || this.view !== initial) return
      if (!remote) throw new MissingAccountPlan()
      const plan = remote.version === version && !initial.plan.fromDevice ? initial.plan : await openPlan(this.uid, id)
      // Never let an earlier read replace a newer edit or write.
      if (this.view === initial && (initial.error || plan !== initial.plan)) this.set({ plan })
    } catch (reason) {
      if (this.view === initial) this.pause(reason)
    } finally {
      this.reading = false
    }
  }

  private pause(reason: unknown) {
    const removed = reason instanceof MissingAccountPlan
    const invalid = reason instanceof InvalidAccountPlan
    let error = 'Sync paused. Check your connection or sign-in and retry.'
    if (this.view.draft) error = 'Sync paused. Your edits stay in this tab. Editing resumes after sync. Retry or copy the plan before leaving.'
    if (this.view.durable) error = 'Saved on this device. Sync will retry automatically when connected.'
    if (invalid) error = reason.message
    if (removed) {
      error = 'This account plan is unavailable. Copy any edits before leaving.'
      if (this.journal) void forgetCachedPlan(this.journal.scope, this.view.plan.info.id).catch(() => {})
    }
    this.set({ ...this.view, saving: false, removed, invalid, error })
  }

  async save() {
    const { plan, draft, pending, saving, removed } = this.view
    if (!draft || saving || pending || removed || this.closed || this.view.invalid) return
    clearTimeout(this.timer)
    if (this.journal && draft.every((item, i) => item.status === plan.bundle.history[0]!.items[i]?.status)) {
      return this.revert(plan, draft)
    }
    if (this.journal && navigator.onLine === false) {
      if (this.checkpoint) await this.checkpoint
      if (this.view.draft === draft) this.set({ ...this.view, offline: !this.view.error || this.view.offline, error: this.view.durable
        ? 'Saved on this device. Sync will retry automatically when connected.' : 'Offline. Copy your edits before leaving.' })
      return
    }
    this.set({ ...this.view, saving: true, offline: false, error: undefined })
    try {
      // An offline drawing is for display. Rebase only its edited statuses on a fresh account read.
      if (plan.fromDevice) throw new StaleAccountPlan()
      await this.write(plan, draft)
    } catch (reason) {
      if (this.closed) return
      if (!(reason instanceof StaleAccountPlan)) return this.pause(reason)
      try {
        const remote = await openPlan(this.uid, plan.info.id)
        if (this.closed) return
        if (this.attempted && remote.bundle.history.some(row => row.id === this.attempted)) {
          this.attempted = undefined
          return this.finish(remote)
        }
        this.attempted = undefined
        const base = plan.bundle.history[0]!
        const merged = continuousRevision(remote.bundle.history, base)
          ? mergePlanProgress(base, draft, remote.bundle.history[0]!) : { kind: 'revision' as const }
        if (merged.kind === 'revision' || merged.conflicts.length) {
          this.set({ ...this.view, saving: false, pending: { remote, merge: merged.kind === 'revision' ? null : merged } })
          return
        }
        // One conditional retry. Another simultaneous writer leaves a draft for the next sync.
        this.set({ plan: remote, draft: merged.items, saving: true })
        await this.write(remote, merged.items)
      } catch (second) {
        this.pause(second)
      }
    }
  }

  private async write(plan: AccountPlan, items: ImplementationItem[]) {
    const latest = plan.bundle.history[0]!
    if (items.every((item, i) => item.status === latest.items[i]?.status)) return this.finish(plan)
    if (this.journal) {
      this.keep(plan, items)
      if (!await this.checkpoint) throw new Error('Cannot checkpoint these edits.')
      if (this.closed || this.journal.scope !== progressScope(this.uid)) return
    }
    this.attempted ??= crypto.randomUUID()
    const entry = { ...latest, id: this.attempted, at: Date.now(), items }
    const bundle = { ...plan.bundle, history: [entry, ...plan.bundle.history] }
    const saved = await syncPlan(this.uid, bundle, plan.info)
    await this.finish(saved)
  }

  resolve = (choices: Map<string, string>) => {
    const pending = this.view.pending
    if (!pending) return
    const { merge, remote } = pending
    if (!merge) {
      this.set({ ...this.view, saving: true })
      void this.finish(remote)
      return
    }
    if (merge.conflicts.some(c => !choices.has(c.key))) return
    const draft = merge.items.map(item => ({ ...item, status: choices.get(item.key) ?? item.status }))
    this.set({ plan: remote, draft })
    this.keep(remote, draft)
    void this.save()
  }
}
