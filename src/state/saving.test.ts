import { beforeEach, describe, expect, it, vi } from 'vitest'
import { storedDiagram } from '../io/diagrams.ts'
import * as files from '../io/importExport.ts'
import { NOT_KEPT, STORAGE_KEY, parseSaved } from '../io/storage.ts'
import type { Saved, StorageLike } from '../io/storage.ts'
import { model, node } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams } from './diagrams.ts'
import { saveOpen } from './saving.ts'
import { createInitialState, useDiagram } from './store.ts'
import { markStale, resetForTests } from './staleTab.ts'
import { useUi } from './ui.ts'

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
