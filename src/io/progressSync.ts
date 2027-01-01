import type { ImplementationItem } from '../model/implementationProgress.ts'
import { mergePlanProgress } from '../model/mergePlanProgress.ts'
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

  constructor(uid: string, plan: AccountPlan) {
    this.uid = uid
    this.view = { plan }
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
    const refresh = () => {
      if (!document.hidden) void this.refresh()
    }
    const preventLoss = (event: BeforeUnloadEvent) => {
      if (this.view.draft) {
        event.preventDefault()
        event.returnValue = true
      }
    }
    const poll = setInterval(refresh, 20_000)
    window.addEventListener('focus', refresh)
    window.addEventListener('online', refresh)
    document.addEventListener('visibilitychange', refresh)
    window.addEventListener('beforeunload', preventLoss)
    return () => {
      this.closed = true
      clearTimeout(this.timer)
      clearInterval(poll)
      window.removeEventListener('focus', refresh)
      window.removeEventListener('online', refresh)
      document.removeEventListener('visibilitychange', refresh)
      window.removeEventListener('beforeunload', preventLoss)
    }
  }

  edit = (key: string, status: string) => {
    const { plan, draft, saving, pending, removed } = this.view
    if (saving || pending || removed || this.closed || (draft && this.view.error)) return
    const base = plan.bundle.history[0]!.items
    const items = (draft ?? base).map(item => item.key === key ? { ...item, status } : item)
    clearTimeout(this.timer)
    if (items.every((item, i) => item.status === base[i]!.status)) return this.set({ plan })
    this.set({ plan, draft: items })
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
      const plan = remote.version === version ? initial.plan : await openPlan(this.uid, id)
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
    if (invalid) error = reason.message
    if (removed) error = 'This account plan is unavailable. Copy any edits before leaving.'
    this.set({ ...this.view, saving: false, removed, invalid, error })
  }

  async save() {
    const { plan, draft, pending, saving, removed } = this.view
    if (!draft || saving || pending || removed || this.closed || this.view.invalid) return
    clearTimeout(this.timer)
    this.set({ plan, draft, saving: true })
    try {
      await this.write(plan, draft)
    } catch (reason) {
      if (this.closed) return
      if (!(reason instanceof StaleAccountPlan)) return this.pause(reason)
      try {
        const remote = await openPlan(this.uid, plan.info.id)
        if (this.closed) return
        if (this.attempted && remote.bundle.history.some(row => row.id === this.attempted)) {
          this.attempted = undefined
          return this.set({ plan: remote })
        }
        this.attempted = undefined
        const merged = mergePlanProgress(plan.bundle.history[0]!, draft, remote.bundle.history[0]!)
        if (merged.kind === 'revision' || merged.conflicts.length) {
          this.set({ plan, draft, pending: { remote, merge: merged.kind === 'revision' ? null : merged } })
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
    if (items.every((item, i) => item.status === latest.items[i]?.status)) return this.set({ plan })
    this.attempted ??= crypto.randomUUID()
    const entry = { ...latest, id: this.attempted, at: Date.now(), items }
    const bundle = { ...plan.bundle, history: [entry, ...plan.bundle.history] }
    const saved = await syncPlan(this.uid, bundle, plan.info)
    this.attempted = undefined
    this.set({ plan: saved })
  }

  resolve = (choices: Map<string, string>) => {
    const pending = this.view.pending
    if (!pending) return
    const { merge, remote } = pending
    if (!merge) return this.set({ plan: remote })
    if (merge.conflicts.some(c => !choices.has(c.key))) return
    const draft = merge.items.map(item => ({ ...item, status: choices.get(item.key) ?? item.status }))
    this.set({ plan: remote, draft })
    void this.save()
  }
}
