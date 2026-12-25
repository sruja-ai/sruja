import type { Viewport } from '@xyflow/react'
import { useCallback, useEffect, useRef } from 'react'
import { endTyping } from '../canvas/focusedItem.ts'
import { downloadDiagram } from '../io/importExport.ts'
import { storedDiagram, upsertDiagram } from '../io/diagrams.ts'
import { guardTree } from './diagrams.ts'
import { DEFAULT_VIEWPORT, NOT_KEPT, STORAGE_KEY, loadSaved, pageStorage, saveSaved } from '../io/storage.ts'
import type { Prefs, Saved, StorageLike } from '../io/storage.ts'
import type { Model } from '../model/types.ts'
import { refreshKeptViews, useDiagrams } from './diagrams.ts'
import { useDiagram } from './store.ts'
import { foreignSave, hasUnsavedWork, isStale, markStale, takenOverBy } from './staleTab.ts'
import { holdRefusedVersion } from './refusedVersion.ts'
import { keepUndo } from './undoKeeper.ts'
import { useUi } from './ui.ts'
import type { Toast } from './ui.ts'

/** How long after a change to wait before saving, so a stream of changes is one save. */
const DELAY = 400

/** What the last save wrote, so that saving again with nothing changed does not light the light. */
let lastSaved: string | null = null

/** The message of a save the browser could not keep, wherever it was said. */
const isNotKept = (toast: Toast): boolean => toast.message === NOT_KEPT

/**
 * Saves the open diagram, its view and the preferences, and says how it went in the status line. The other diagrams are
 * read back as they were kept, and only the open one is written afresh. Says how it went, too, when the browser could
 * not keep it: the light, and the message with "Download it".
 */
export function saveOpen(latest: { model: Model; viewport: Viewport | null; prefs: Prefs }, storage: StorageLike = pageStorage()): void {
  const { id, name } = useDiagrams.getState()
  // Until a diagram is open there is nothing to save it under: writing would only add an empty one.
  if (id === '') return
  keepUndo(id, useDiagram.getState().history, useDiagram.getState().model)
  // Where the diagram sits in its system is carried over from what is kept: only the drawing is written afresh.
  const known = loadSaved(storage).saved?.diagrams.find((diagram) => diagram.id === id)
  const current = storedDiagram(latest.model, latest.viewport ?? DEFAULT_VIEWPORT, { id, name, systemId: known?.systemId, parent: known?.parent })
  const kept = loadSaved(storage).saved
  // A tab that has fallen behind writes nothing: another tab has saved this diagram since this one
  // last saw or kept it, and what is drawn here would go over the newer version. What is on screen
  // stays as it is, with the way out on show. The ask is made again on the way out, since the page
  // hides through this same save, and a reload must take nothing that is kept away.
  if (isStale()) {
    holdRefusedVersion(kept !== undefined && known === undefined, known)
    return
  }
  const verdict = takenOverBy(id, kept, current.model)
  if (verdict !== 'clean') {
    markStale(kept?.diagrams.find((diagram) => diagram.id === id)?.name ?? name, verdict === 'deleted')
    holdRefusedVersion(verdict === 'deleted', known)
    return
  }
  // The UI's preferences never carry the recent list or the diagrams seen: those are kept with the
  // save and must not be thrown away every time the diagram is written (spec 19, N.2b).
  const prefs = { ...kept?.prefs, ...latest.prefs, recentDiagrams: kept?.prefs?.recentDiagrams, seenDiagrams: kept?.prefs?.seenDiagrams ?? latest.prefs.seenDiagrams }
  // The systems stand as they were kept here; what the open diagram's place in them is comes with the store's own wiring.
  const base: Saved = kept ? { ...kept, open: id, prefs } : { version: 3, open: id, prefs, diagrams: [], systems: {} }
  const saved = upsertDiagram(base, current)
  // A save that would leave a tree that does not stand (a block gone that a diagram is the inside
  // of, until the change makes deleting it ask) is not written: what is kept stays as it was, so
  // nothing else is lost with it.
  const guarded = guardTree(saved)
  if (guarded === null) {
    const ui = useUi.getState()
    ui.setSaved('unsaved')
    ui.toast('error', NOT_KEPT, {
      action: { label: 'Download it', run: () => downloadDiagram(useDiagram.getState().model, useDiagrams.getState().name) },
      stays: true,
    })
    return
  }

  const ui = useUi.getState()
  // Panning, zooming and preferences are saved too, but quietly: only a change to the diagram, or which one is open,
  // is worth a light.
  const shown = `${id}:${JSON.stringify(latest.model)}`
  if (shown !== lastSaved) ui.setSaved('saving')
  lastSaved = shown

  if (saveSaved(guarded, storage)) {
    // Everything on screen is kept now, so a message still on show that says otherwise is taken away,
    // unless an open name box still holds a name that was refused.
    const told = useDiagrams.getState().refusedRename === null ? ui.toasts.find(isNotKept) : undefined
    if (told) ui.dismissToast(told.id)
    ui.setSaved('saved')
    return
  }

  // Storage can be full, or unavailable in a private mode. The diagram is still on screen, so it can be kept as a file.
  ui.setSaved('unsaved')
  // A message already on show is not shown again (the store sees to it), so this is on show once for as long as nobody
  // dismisses it, and comes back with the next change that is lost. Its own action, "Download it", dismisses it, and
  // what is drawn after that is kept nowhere else. The action reads the diagram when it is pressed, not when the message
  // was made: what is on screen by then is what is not kept.
  ui.toast('error', NOT_KEPT, {
    action: { label: 'Download it', run: () => downloadDiagram(useDiagram.getState().model, useDiagrams.getState().name) },
    // About the browser and not about a diagram: opening another diagram does not take it away.
    stays: true,
  })
}

/** The field still being typed in, if one has the focus. */
function typedIn(): HTMLInputElement | HTMLTextAreaElement | null {
  const field = document.activeElement
  return field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ? field : null
}

/**
 * Saves on the way out, when the page is reloaded or closed. The field still being typed in is ended first, so its
 * text goes into the diagram the way it does when the field is left: Escape and a number that does not read are still
 * not saved. The diagram that is saved is the one the store holds at that moment, and not the one of the last drawing,
 * which was made before that text went in.
 */
export function saveOnExit(view: { viewport: Viewport | null; prefs: Prefs }, storage: StorageLike = pageStorage()): void {
  const field = typedIn()
  if (field) endTyping(field)
  saveOpen({ ...view, model: useDiagram.getState().model }, storage)
}

/**
 * Saves this tab's unsaved work when the page goes out of sight, as a phone's tab is in the background. That includes
 * an edit whose delayed save has not run yet, as well as text still being typed in. The focus, the caret and anything
 * open stay as they were. A tab with nothing unsaved writes nothing, so it is not held apart by another tab's work.
 */
export function saveWhenHidden(view: { viewport: Viewport | null; prefs: Prefs }, storage: StorageLike = pageStorage()): void {
  const field = typedIn()
  if (field) endTyping(field)
  if (hasUnsavedWork(useDiagrams.getState())) saveOpen({ ...view, model: useDiagram.getState().model }, storage)
}

/**
 * Saves the open diagram, its view and the preferences shortly after each change, and once more when the page goes
 * away or out of sight, after the field still being typed in has written its text. The steps back are kept with the
 * tab, so a reload does not take away the last edit's undo. Nothing is saved before the saved diagrams have been read (`ready`):
 * if that read goes wrong the app starts fresh, and writing an empty diagram over them would destroy them.
 */
export function useSaving(ready: boolean, model: Model, viewport: Viewport | null, prefs: Prefs): void {
  const latest = useRef({ model, viewport, prefs })

  useEffect(() => {
    latest.current = { model, viewport, prefs }
  })

  const save = useCallback(() => saveOpen(latest.current), [])

  // Before a diagram is switched, renamed, copied or removed, this save is handed to the diagrams.
  useEffect(() => {
    if (!ready) return
    useDiagrams.setState({ flush: save })
    return () => useDiagrams.setState({ flush: () => undefined })
  }, [ready, save])

  useEffect(() => {
    if (!ready) return
    const timer = setTimeout(save, DELAY)
    return () => clearTimeout(timer)
  }, [ready, model, viewport, prefs, save])

  // A reload or a close is told with pagehide, and everything is saved. A tab put out of sight, as a phone's is in the
  // background, is told with the page going hidden, and this tab's unsaved work is saved with the focus left where it is.
  const onExit = useCallback(() => saveOnExit(latest.current), [])
  const onHidden = useCallback(() => saveWhenHidden(latest.current), [])
  useEffect(() => {
    if (!ready) return
    const whenHidden = () => {
      if (document.visibilityState === 'hidden') onHidden()
    }
    window.addEventListener('pagehide', onExit)
    document.addEventListener('visibilitychange', whenHidden)
    return () => {
      window.removeEventListener('pagehide', onExit)
      document.removeEventListener('visibilitychange', whenHidden)
    }
  }, [ready, onExit, onHidden])

  // What another tab saves is told to this one by the browser as it happens: the kept views read it
  // again, and where this tab is holding work the kept save does not have, the tab is held apart
  // before its own save can put it over the newer one.
  useEffect(() => {
    if (!ready) return
    const onStorage = (event: StorageEvent) => {
      if (event.key !== STORAGE_KEY) return
      refreshKeptViews()
      foreignSave(event.newValue, useDiagrams.getState())
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [ready])
}
