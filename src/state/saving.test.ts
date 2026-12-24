import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { storedDiagram } from '../io/diagrams.ts'
import * as files from '../io/importExport.ts'
import { NOT_KEPT, STORAGE_KEY, parseSaved } from '../io/storage.ts'
import type { Saved, StorageLike } from '../io/storage.ts'
import { model, node } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams } from './diagrams.ts'
import { saveOnExit, saveOpen } from './saving.ts'
import { createInitialState, useDiagram } from './store.ts'
import { markStale, resetForTests } from './staleTab.ts'
import { useUi } from './ui.ts'
import { keptUndo, useUndoStorage } from './undoKeeper.ts'

/** A stand-in for the browser's local storage. */
function keeping(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

/** One that keeps nothing, as a browser does when its storage is full. */
const keepingNothing = (): StorageLike => ({
  getItem: () => null,
  setItem: () => {
    throw new Error('The storage is full.')
  },
  removeItem: () => undefined,
})

/** What is on screen now, as the app hands it to the save. */
const onScreen = () => ({ model: useDiagram.getState().model, viewport: null, prefs: {} })
const messages = () => useUi.getState().toasts.map((toast) => toast.message)
const light = () => useUi.getState().saved

beforeEach(() => {
  resetForTests()
  useUi.setState({ toasts: [], saved: 'idle', staleTab: null })
  useDiagrams.setState(createDiagramsState(), true)
  useDiagram.setState(createInitialState(), true)
  useDiagrams.getState().adopt({ id: 'd1', name: 'Orders', viewport: null, listing: [{ id: 'd1', name: 'Orders', savedAt: 1 }] })
  useDiagram.getState().open(model([node('svc1', 'service')]))
})

/** What another tab has saved, written straight into the storage behind this tab's back: it never passes through this page's own save. */
function foreignSaveOf(where: StorageLike, diagrams: Saved['diagrams']): void {
  const kept = parseSaved(where.getItem(STORAGE_KEY)).saved
  if (kept === undefined) throw new Error('The test saves first, so there is something to change.')
  where.setItem(STORAGE_KEY, JSON.stringify({ ...kept, diagrams }))
}

describe('saying how a save went', () => {
  it('says nothing when the browser kept it, and the light says so', () => {
    const where = keeping()

    saveOpen(onScreen(), where)

    expect(messages()).toEqual([])
    expect(light()).toBe('saved')
    expect(parseSaved(where.getItem(STORAGE_KEY) ?? '').saved?.diagrams.map((diagram) => diagram.name)).toEqual(['Orders'])
  })

  it('says once that the browser could not keep it, however many changes are lost while the message is on show', () => {
    const where = keepingNothing()
    saveOpen(onScreen(), where)
    useDiagram.getState().addBlock('database', { x: 400, y: 0 })
    saveOpen(onScreen(), where)
    useDiagram.getState().addBlock('queue', { x: 800, y: 0 })
    saveOpen(onScreen(), where)

    expect(messages()).toEqual([NOT_KEPT])
    expect(light()).toBe('unsaved')
  })

  it('says it again once the message has been dismissed, since what is drawn after that is kept nowhere else', () => {
    const where = keepingNothing()
    saveOpen(onScreen(), where)
    // As its own action, "Download it", takes it away.
    const [first] = useUi.getState().toasts
    if (first) useUi.getState().dismissToast(first.id)
    expect(messages()).toEqual([])

    useDiagram.getState().addBlock('database', { x: 400, y: 0 })
    saveOpen(onScreen(), where)

    expect(messages()).toEqual([NOT_KEPT])
  })

  it('takes the message away when a save keeps everything again', () => {
    saveOpen(onScreen(), keepingNothing())
    expect(messages()).toEqual([NOT_KEPT])

    saveOpen(onScreen(), keeping())

    expect(messages()).toEqual([])
    expect(light()).toBe('saved')
  })

  it('hands over, from the message, the diagram as it is on screen and not as it was when the message was made', () => {
    const handed = vi.spyOn(files, 'downloadDiagram').mockImplementation(() => undefined)
    saveOpen(onScreen(), keepingNothing())
    // Drawn in the moment before the button is pressed, after the save that made the message.
    const added = useDiagram.getState().addBlock('database', { x: 400, y: 0 })

    useUi.getState().toasts[0]?.action?.run()

    expect(handed).toHaveBeenCalledOnce()
    expect(handed.mock.calls[0]?.[0].nodes.map((block) => block.id)).toEqual(['svc1', added])
  })
})

describe('a tab that fell behind another tab', () => {
  it('writes nothing over what another tab saved of the same diagram', () => {
    const where = keeping()
    // This tab's own save sets down what it knows of the diagram.
    saveOpen(onScreen(), where)
    // Another tab saves it again, with a drawing of its own.
    const kept = parseSaved(where.getItem(STORAGE_KEY)).saved!
    foreignSaveOf(where, [storedDiagram(model([node('theirs', 'service')]), null, { id: 'd1', name: 'Orders', systemId: kept.diagrams[0]?.systemId, parent: null })])
    const drawn = useDiagram.getState().addBlock('mine', { x: 400, y: 0 })

    saveOpen(onScreen(), where)

    // What the other tab kept stands; this tab's edit is on screen only, with the way out on show.
    const keptNow = parseSaved(where.getItem(STORAGE_KEY)).saved!
    expect(keptNow.diagrams.find((diagram) => diagram.id === 'd1')?.model.nodes.map((one) => one.id)).toEqual(['theirs'])
    expect(useDiagram.getState().model.nodes.map((one) => one.id)).toEqual(['svc1', drawn])
    expect(useUi.getState().staleTab).toEqual({ name: 'Orders', deleted: false })
    expect(useUi.getState().saved).toBe('unsaved')
  })

  it('goes on saving when another tab touched a different diagram, so edits to separate diagrams both stand', () => {
    const where = keeping()
    saveOpen(onScreen(), where)
    const kept = parseSaved(where.getItem(STORAGE_KEY)).saved!
    foreignSaveOf(where, [
      ...kept.diagrams,
      storedDiagram(model([node('sku1', 'service')]), null, { id: 'd2', name: 'Stock', systemId: kept.diagrams[0]?.systemId, parent: null }),
    ])
    const drawn = useDiagram.getState().addBlock('mine', { x: 400, y: 0 })

    saveOpen(onScreen(), where)

    const keptNow = parseSaved(where.getItem(STORAGE_KEY)).saved!
    expect(keptNow.diagrams.find((diagram) => diagram.id === 'd1')?.model.nodes.map((one) => one.id)).toEqual(['svc1', drawn])
    expect(keptNow.diagrams.find((diagram) => diagram.id === 'd2')?.name).toBe('Stock')
    expect(useUi.getState().staleTab).toBeNull()
  })

  it('writes nothing over a diagram another tab deleted', () => {
    const where = keeping()
    saveOpen(onScreen(), where)
    foreignSaveOf(where, [])
    useDiagram.getState().addBlock('mine', { x: 400, y: 0 })

    saveOpen(onScreen(), where)

    // The deletion stands, and this tab's version is on screen with its way out.
    expect(parseSaved(where.getItem(STORAGE_KEY)).saved?.diagrams).toEqual([])
    expect(useUi.getState().staleTab).toEqual({ name: 'Orders', deleted: true })
    expect(useUi.getState().saved).toBe('unsaved')
  })

  it('does not write on the way out, so a reload takes nothing that is kept away', () => {
    const where = keeping()
    saveOpen(onScreen(), where)
    // The tab fell behind; the page is going away (pagehide runs this same save).
    markStale('Orders', false)
    const asItWas = where.getItem(STORAGE_KEY)
    const drawn = useDiagram.getState().addBlock('mine', { x: 400, y: 0 })

    saveOpen(onScreen(), where)

    expect(where.getItem(STORAGE_KEY)).toBe(asItWas)
    expect(useDiagram.getState().model.nodes.map((one) => one.id)).toEqual(['svc1', drawn])
  })
})

describe('the save on the way out, when the page is reloaded or closed or put out of sight', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    useUndoStorage(null)
  })

  /**
   * The page as the saving asks what has the focus: what has it answers to the input globals. A field writes when the
   * browser tells it the focus went elsewhere, and `blur` is what tells it so, or does not: one that no longer tells
   * anything stands for a page that is closing, which the browser no longer gives the focus to.
   */
  function focused(activeElement: unknown, writes?: () => void, blurTells = true) {
    const listeners = new Map<string, Set<() => void>>()
    class Field {
      blur = vi.fn(() => {
        if (blurTells) for (const listener of listeners.get('focusout') ?? []) listener()
      })
      closest() {
        return null
      }
      addEventListener(type: string, listener: () => void) {
        listeners.set(type, new Set(listeners.get(type)).add(listener))
      }
      removeEventListener(type: string, listener: () => void) {
        listeners.get(type)?.delete(listener)
      }
      dispatchEvent(event: { type: string }) {
        for (const listener of listeners.get(event.type) ?? []) listener()
        return true
      }
    }
    const field = new Field()
    if (writes) listeners.set('focusout', new Set([writes]))
    vi.stubGlobal('HTMLInputElement', Field)
    vi.stubGlobal('HTMLTextAreaElement', class {})
    vi.stubGlobal('FocusEvent', class {
      type: string
      constructor(type: string) {
        this.type = type
      }
    })
    vi.stubGlobal('document', { activeElement: writes ? field : activeElement })
    return field
  }

  /** A field being typed in, as the page holds one: it has the focus, and its own blur is what writes its text to the diagram. */
  const typing = (writes: () => void, blurTells = true) => focused(null, writes, blurTells)

  /** The tab's own storage, where the steps back are kept. */
  const tab = () => {
    const items = new Map<string, string>()
    return {
      getItem: (key: string) => items.get(key) ?? null,
      setItem: (key: string, value: string) => void items.set(key, value),
    }
  }

  const nameKept = (where: StorageLike) => parseSaved(where.getItem(STORAGE_KEY)).saved?.diagrams[0]?.model.nodes[0]?.name

  it('ends the field being typed in first, so its text is in what is saved', () => {
    const where = keeping()
    typing(() => useDiagram.getState().updateBlock('svc1', { name: 'Triage Desk' }))

    saveOnExit({ viewport: null, prefs: {} }, where)

    expect(nameKept(where)).toBe('Triage Desk')
  })

  it('saves what the store holds at that moment, which no drawing has shown yet', () => {
    focused(null)
    const where = keeping()
    // Changed after the last drawing, as the blur of a field writes.
    useDiagram.getState().updateBlock('svc1', { name: 'Triage Desk' })

    saveOnExit({ viewport: null, prefs: {} }, where)

    expect(nameKept(where)).toBe('Triage Desk')
  })

  it('leaves the focus where it is when what has it is not a field', () => {
    class Button {
      blur = vi.fn()
    }
    const button = new Button()
    focused(button)

    saveOnExit({ viewport: null, prefs: {} }, keeping())

    expect(button.blur).not.toHaveBeenCalled()
  })

  it('keeps the step back with the save, so the typed text can be taken back after a reload', () => {
    const where = tab()
    useUndoStorage(where)
    const before = useDiagram.getState().model.nodes[0]?.name
    typing(() => useDiagram.getState().updateBlock('svc1', { name: 'Triage Desk' }))

    saveOnExit({ viewport: null, prefs: {} }, keeping())

    expect(useDiagram.getState().history.past).toHaveLength(1)
    // The one step kept is the diagram as it was before the text went in.
    expect(keptUndo('d1').past.map((step) => step.nodes[0]?.name)).toEqual([before])
  })

  it('tells the field itself when the browser moves the focus on without telling it, as one does to a page that is closing', () => {
    const where = keeping()
    const writes = vi.fn(() => useDiagram.getState().updateBlock('svc1', { name: 'Triage Desk' }))
    typing(writes, false)

    saveOnExit({ viewport: null, prefs: {} }, where)

    expect(writes).toHaveBeenCalledOnce()
    expect(nameKept(where)).toBe('Triage Desk')
  })

  it('writes nothing over what another tab kept, and keeps the typed text on screen', () => {
    const where = keeping()
    // This tab's own save sets down what it knows of the diagram, and another tab then saves it again.
    saveOpen(onScreen(), where)
    const kept = parseSaved(where.getItem(STORAGE_KEY)).saved!
    foreignSaveOf(where, [storedDiagram(model([node('theirs', 'service')]), null, { id: 'd1', name: 'Orders', systemId: kept.diagrams[0]?.systemId, parent: null })])
    const asItWas = where.getItem(STORAGE_KEY)
    typing(() => useDiagram.getState().updateBlock('svc1', { name: 'Triage Desk' }))

    saveOnExit({ viewport: null, prefs: {} }, where)

    expect(where.getItem(STORAGE_KEY)).toBe(asItWas)
    expect(useDiagram.getState().model.nodes.map((one) => one.name)).toEqual(['Triage Desk'])
    expect(useUi.getState().staleTab).toEqual({ name: 'Orders', deleted: false })
  })

  it('keeps the typed text on screen to download when the browser could not keep it', () => {
    const handed = vi.spyOn(files, 'downloadDiagram').mockImplementation(() => undefined)
    handed.mockClear()
    typing(() => useDiagram.getState().updateBlock('svc1', { name: 'Triage Desk' }))

    saveOnExit({ viewport: null, prefs: {} }, keepingNothing())

    expect(messages()).toEqual([NOT_KEPT])
    expect(light()).toBe('unsaved')
    useUi.getState().toasts[0]?.action?.run()
    expect(handed.mock.calls.at(-1)?.[0].nodes.map((one) => one.name)).toEqual(['Triage Desk'])
  })
})
