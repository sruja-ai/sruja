import type { Model } from '../model/types.ts'
import { sameDiagram } from '../state/history.ts'

type Status = { state: 'clean' | 'dirty' | 'saving' | 'error', error?: string }

// One instance per open account diagram. The caller owns durable local storage and sync.
export class CanvasAutosave {
  private saved: Model
  private latest: Model
  private readonly persist: (model: Model) => Promise<void>
  private status: Status = { state: 'clean' }
  private listeners = new Set<() => void>()
  private timer?: ReturnType<typeof setTimeout>
  private deadline?: number
  private writing?: Promise<boolean>
  private disposed = false

  constructor(initial: Model, persist: (model: Model) => Promise<void>) {
    this.latest = this.saved = initial
    this.persist = persist
  }

  read = () => this.status

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }

  private publish(status: Status) {
    if (status.state === this.status.state && status.error === this.status.error) return
    this.status = status
    for (const listener of this.listeners) listener()
  }

  reset(model: Model): boolean {
    if (this.disposed || this.status.state !== 'clean') return false
    this.latest = this.saved = model
    return true
  }

  edit(model: Model): void {
    if (this.disposed) return
    this.latest = model
    // An undo during a write may require writing the original diagram back.
    if (!this.writing && sameDiagram(this.saved, model)) {
      this.cancelTimer()
      this.publish({ state: 'clean' })
      return
    }
    clearTimeout(this.timer)
    const now = Date.now()
    this.deadline ??= now + 2000
    this.timer = setTimeout(() => {
      this.timer = undefined
      void this.run(false)
    }, Math.max(0, Math.min(500, this.deadline - now)))
    this.publish({ state: 'dirty' })
  }

  flush(): Promise<boolean> {
    return this.run(true)
  }

  private async run(drain: boolean): Promise<boolean> {
    while (!this.disposed) {
      if (!this.writing) {
        if (this.status.state === 'clean') return true
        this.cancelTimer()
        this.writing = this.write(this.latest)
        this.publish({ state: 'saving' })
      }
      if (!await this.writing) return false
      // Automatic saves respect the next edit's debounce. Explicit flushes drain it.
      if (!drain) return true
    }
    return false
  }

  private async write(model: Model): Promise<boolean> {
    // Install the shared promise before the callback can throw or re-enter.
    await Promise.resolve()
    if (this.disposed) return false
    try {
      await this.persist(model)
    } catch (error) {
      this.writing = undefined
      if (this.disposed) return false
      if (sameDiagram(model, this.latest)) {
        this.cancelTimer()
        this.publish({ state: 'error', error: error instanceof Error ? error.message : String(error) })
      } else {
        this.edit(this.latest)
      }
      return false
    }
    this.writing = undefined
    if (this.disposed) return false
    this.saved = model
    if (sameDiagram(model, this.latest)) {
      this.cancelTimer()
      this.publish({ state: 'clean' })
    } else if (this.timer === undefined) {
      void this.run(false)
    }
    return true
  }

  private cancelTimer() {
    clearTimeout(this.timer)
    this.timer = this.deadline = undefined
  }

  dispose(): void {
    this.disposed = true
    this.cancelTimer()
    this.listeners.clear()
  }
}
