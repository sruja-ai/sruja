import type { Viewport } from '@xyflow/react'
import { useCallback, useEffect, useRef } from 'react'
import { downloadDiagram } from '../io/importExport.ts'
import { storedDiagram, upsert } from '../io/diagrams.ts'
import { DEFAULT_VIEWPORT, loadSaved, saveSaved } from '../io/storage.ts'
import type { Prefs, Saved } from '../io/storage.ts'
import type { Model } from '../model/types.ts'
import { useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { keepUndo } from './undoKeeper.ts'
import { useUi } from './ui.ts'

/** How long after a change to wait before saving, so a stream of changes is one save. */
const DELAY = 400

/**
 * Saves the open diagram, its view and the preferences shortly after each change, and once more
 * when the page goes away. The other diagrams are read back as they were kept, and the steps back
 * are kept with the tab, so a reload does not take away the last edit's undo. Says how it went in
 * the status line. Nothing is saved before the saved diagrams have been read (`ready`): if that
 * read goes wrong the app starts fresh, and writing an empty diagram over them would destroy them.
 */
export function useSaving(ready: boolean, model: Model, viewport: Viewport | null, prefs: Prefs): void {
  const latest = useRef({ model, viewport, prefs })
  const lastSaved = useRef<string | null>(null)
  const warned = useRef(false)

  useEffect(() => {
    latest.current = { model, viewport, prefs }
  })

  const save = useCallback(() => {
    const { id, name } = useDiagrams.getState()
    // Until a diagram is open there is nothing to save it under: writing would only add an empty one.
    if (id === '') return
    keepUndo(id, useDiagram.getState().history)
    // The other diagrams are left as they were kept, where they were; only the open one is written afresh.
    const current = storedDiagram(latest.current.model, latest.current.viewport ?? DEFAULT_VIEWPORT, { id, name })
    const kept = loadSaved().saved
    const base: Saved = kept ? { ...kept, open: id, prefs: latest.current.prefs } : { version: 2, open: id, prefs: latest.current.prefs, diagrams: [] }
    const saved = upsert(base, current)

    const ui = useUi.getState()
    // Panning, zooming and preferences are saved too, but quietly: only a change to the diagram,
    // or which one is open, is worth a light.
    const shown = `${id}:${JSON.stringify(latest.current.model)}`
    if (shown !== lastSaved.current) ui.setSaved('saving')
    lastSaved.current = shown

    if (saveSaved(saved)) {
      warned.current = false
      ui.setSaved('saved')
      return
    }

    // Storage can be full, or unavailable in a private mode. The diagram is still on screen, so it
    // can be kept as a file; the person is told once, not after every change.
    ui.setSaved('unsaved')
    if (warned.current) return
    warned.current = true
    ui.toast('error', 'This browser could not save the diagram. It may be full, or in a private mode that keeps nothing.', {
      action: { label: 'Download it', run: () => downloadDiagram(latest.current.model, name) },
      // About the browser and not about a diagram: opening another diagram does not take it away.
      stays: true,
    })
  }, [])

  // Before a diagram is switched, renamed, copied or removed, this save is handed to the diagrams.
  useEffect(() => {
    useDiagrams.setState({ flush: save })
    return () => useDiagrams.setState({ flush: () => undefined })
  }, [save])

  useEffect(() => {
    if (!ready) return
    const timer = setTimeout(save, DELAY)
    return () => clearTimeout(timer)
  }, [ready, model, viewport, prefs, save])

  useEffect(() => {
    if (!ready) return
    window.addEventListener('pagehide', save)
    return () => window.removeEventListener('pagehide', save)
  }, [ready, save])
}
