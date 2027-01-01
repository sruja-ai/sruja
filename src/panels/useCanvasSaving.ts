import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { AccountPlan } from '../io/accountPlans.ts'
import { CanvasAutosave } from '../io/canvasAutosave.ts'
import type { CanvasIO } from './AccountPlans.tsx'
import type { DesignEdit } from '../io/offlineDesigns.ts'
import { isNote } from '../model/notes.ts'
import type { Model } from '../model/types.ts'
import { sameDiagram } from '../state/history.ts'

export type CanvasAccount = {
  io: CanvasIO
  uid: string
  plan: AccountPlan
  previous?: DesignEdit
  removed?: boolean
  problem?: string
}

class CanvasCursor {
  plan: AccountPlan
  previous?: DesignEdit
  constructor(account: CanvasAccount) {
    this.plan = account.plan
    this.previous = account.previous
  }
  advance(plan: AccountPlan, previous?: DesignEdit) {
    this.plan = plan
    this.previous = previous
  }
}

/** One cursor per open canvas. A remote refresh can advance a clean drawing,
 * but must never move the baseline underneath a local edit. */
export function useCanvasSaving(account: CanvasAccount, side: 'current' | 'target', initial: Model,
  focused: boolean, uncommitted: boolean, adopt: (model: Model) => void) {
  const { uid, plan } = account
  const { designConflict, holdDesign, onDesignSaved, progressScope, saveDesign } = account.io
  const scope = progressScope(uid)
  const [cursor] = useState(() => new CanvasCursor(account))
  const [pending, setPending] = useState(account.previous)
  const [writer] = useState(() => new CanvasAutosave(initial, async model => {
    const base = { ...cursor }
    if (model.nodes.some(node => !node.name.trim() && !isNote(node) &&
      !base.plan.bundle[side].model.nodes.some(original => original.id === node.id && original.name === node.name))) {
      throw new Error('Name the block to resume saving.')
    }
    if (scope !== progressScope(uid)) throw new Error('Reopen this account plan.')
    const saved = await saveDesign(uid, base.plan, base.previous, side, model)
    cursor.advance(cursor.plan, saved)
    setPending(saved)
  }))
  const status = useSyncExternalStore(writer.subscribe, writer.read)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    mounted.current = true
    let release: (() => void) | undefined
    const stop = writer.subscribe(() => {
      const { state } = writer.read()
      if (state === 'dirty' || state === 'saving') release ??= holdDesign(scope, plan.info.id)
      else {
        release?.()
        release = undefined
      }
    })
    const unsubscribe = onDesignSaved((savedScope, saved, token) => {
      if (savedScope !== scope || saved.info.id !== plan.info.id || cursor.previous?.token !== token) return
      // A retry can find our write in history with a newer drawing on top.
      // Keep the visible revision as the edit base until we actually display
      // that newer drawing. Otherwise the next edit could overwrite it.
      const expected = cursor.previous.bundle.history[0]!
      const head = saved.bundle.history[0]!
      cursor.advance(head.current === expected.current && head.target === expected.target
        ? saved : { info: cursor.previous.base, bundle: cursor.previous.bundle })
      setPending(undefined)
    })
    return () => {
      mounted.current = false
      stop()
      unsubscribe()
      release?.()
      // StrictMode mounts effects twice on the same instance.
      queueMicrotask(() => { if (!mounted.current) writer.dispose() })
    }
  }, [cursor, scope, plan.info.id, writer, holdDesign, onDesignSaved])

  useLayoutEffect(() => {
    const base = { ...cursor }
    if (focused || uncommitted || account.previous || plan.fromDevice || status.state !== 'clean') return
    // Another tab can finish this device's queue without firing onDesignSaved
    // here. Only adopt a refreshed plan containing our actual revision.
    if (pending || base.previous) {
      if (!pending || pending.token !== base.previous?.token) return
      if (!account.io.designAcknowledged(pending, plan)) {
        let active = true
        void account.io.drainedUndo(uid, pending, plan).then(done => {
          if (!active || !done || cursor.previous?.token !== pending.token || writer.read().state !== 'clean') return
          cursor.advance(plan)
          setPending(undefined)
        }).catch(() => {}) // An unreadable queue must keep its pending state.
        return () => { active = false }
      }
    } else if (base.plan.info.version === plan.info.version) return
    const incoming = plan.bundle[side].model
    if (!writer.reset(incoming)) return
    cursor.advance(plan)
    if (pending) setPending(undefined)
    if (!sameDiagram(incoming, (pending ?? base.plan).bundle[side].model)) adopt(incoming)
  }, [uid, cursor, account.io, account.previous, focused, uncommitted, pending, plan, side, writer, status, adopt])

  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => {
      if (!uncommitted && writer.read().state === 'clean') return
      event.preventDefault()
      event.returnValue = true
    }
    const flush = () => { if (writer.read().state === 'dirty') void writer.flush() }
    const hidden = () => { if (document.hidden) flush() }
    window.addEventListener('beforeunload', warn)
    window.addEventListener('pagehide', flush)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('beforeunload', warn)
      window.removeEventListener('pagehide', flush)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [uncommitted, writer])

  const conflict = pending && !plan.fromDevice && designConflict(pending, plan.bundle)
  const message = uncommitted ? 'Finish the field to save' :
    status.state === 'saving' || status.state === 'dirty' ? 'Saving on this device…' :
    pending ? 'Saved on this device · ' + (account.removed ? 'Plan unavailable' : conflict ? 'Conflict · Review after closing' : 'Sync pending') :
    account.removed ? 'Plan unavailable' : plan.fromDevice ? 'Offline copy' : account.problem ? 'Sync paused' :
    focused && cursor.plan.info.version !== plan.info.version ? 'Account changed · Leave field to refresh' : 'Synced'
  return { writer, message, problem: status.error }
}
