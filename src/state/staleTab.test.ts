import { beforeEach, describe, expect, it } from 'vitest'
import { STORAGE_KEY, parseSaved, saveSaved } from '../io/storage.ts'
import type { Saved, StorageLike } from '../io/storage.ts'
import { model, node, savedWith, stored } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { carriesWork, foreignSave, isStale, markStale, noteAuthored, noteLoaded, resetForTests, sameRecord, takenOverBy } from './staleTab.ts'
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

/** Puts the store on the open diagram, the way the saving tests do. */
function openedOn(id: string, name: string): void {
  useDiagrams.setState(createDiagramsState(), true)
  useDiagram.setState(createInitialState(), true)
  useDiagrams.getState().adopt({ id, name, viewport: null, listing: [{ id, name, savedAt: 1 }] })
  useDiagram.getState().open(model([node('svc1', 'service')]))
}

beforeEach(() => {
  resetForTests()
  useUi.setState({ toasts: [], saved: 'idle', staleTab: null })
  openedOn('d1', 'Orders')
})

describe('knowing what this tab last saw', () => {
  it('says a diagram is clean while nothing here is known of it yet', () => {
    expect(takenOverBy('d1', savedWith([stored('d1', 'Orders', [node('theirs', 'service')])]))).toBe('clean')
    expect(takenOverBy('d1', null)).toBe('clean')
  })

  it('says clean while what is kept is what this tab wrote last, read back however it was written', () => {
    const mine = savedWith([stored('d1', 'Orders', [node('svc1', 'service')])])
    noteAuthored(mine)
    expect(takenOverBy('d1', mine)).toBe('clean')
    expect(takenOverBy('d1', parseSaved(JSON.stringify(mine)).saved)).toBe('clean')
  })

  it('says clean when another tab saved the same content with its keys in another order, and still finds a change in it', () => {
    const mine = stored('d1', 'Orders', [node('svc1', 'service', { replicas: 2, team: 'Shop' })])
    const reversed = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(reversed)
      return typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value).toReversed().map(([key, held]) => [key, reversed(held)])) : value
    }
    const theirs = reversed(mine) as typeof mine
    expect(JSON.stringify(theirs.model)).not.toBe(JSON.stringify(mine.model))
    noteAuthored(savedWith([mine]))

    expect(takenOverBy('d1', savedWith([theirs]))).toBe('clean')
    expect(sameRecord(mine, theirs)).toBe(true)
    const [block] = theirs.model.nodes
    expect(takenOverBy('d1', savedWith([{ ...theirs, model: { ...theirs.model, nodes: [{ ...block!, name: 'Changed' }] } }]))).toBe('changed')
  })

  it('says another tab has changed the open diagram once what is kept differs from what this tab knew', () => {
    noteAuthored(savedWith([stored('d1', 'Orders', [node('svc1', 'service')])]))
    expect(takenOverBy('d1', savedWith([stored('d1', 'Orders', [node('theirs', 'service')])]))).toBe('changed')
  })

  it('says another tab has deleted the open diagram once what is kept no longer names it', () => {
    noteAuthored(savedWith([stored('d1', 'Orders', [node('svc1', 'service')])]))
    expect(takenOverBy('d1', savedWith([stored('d2', 'Stock', [node('sku1', 'service')])]))).toBe('deleted')
  })

  it('says clean when nothing readable is kept, since writing is how the app mends such storage', () => {
    noteAuthored(savedWith([stored('d1', 'Orders', [node('svc1', 'service')])]))
    expect(takenOverBy('d1', null)).toBe('clean')
  })

  it('says clean about a diagram of another tab, so edits to separate diagrams both stand', () => {
    noteAuthored(savedWith([stored('d1', 'Orders', [node('svc1', 'service')])]))
    expect(takenOverBy('d2', savedWith([stored('d1', 'Orders', [node('theirs', 'service')]), stored('d2', 'Stock', [node('sku1', 'service')])]))).toBe('clean')
  })

  it('protects edits outside the node and edge lists', () => {
    const drawn = stored('d1', 'Orders', [node('svc1', 'service')])
    noteAuthored(savedWith([drawn]))
    const changes = [
      { layout: { svc1: { x: 80, y: 0, w: 200, h: 64 } } },
      { layout: { svc1: { x: 0, y: 0, w: 250, h: 64 } } },
      { layout: { svc1: { x: 0, y: 0, w: 200, h: 150 } } },
      { layers: [{ id: 'l', name: 'API', orientation: 'row' as const, order: 0 }] },
      { comments: [{ id: 'c', target: 'svc1', author: 'A', at: '2026-12-17T00:00:00Z', text: 'Why?' }] },
      { enabledRules: ['review'] },
      { futureField: true },
    ]
    for (const change of changes) {
      const edited = { ...drawn, model: { ...drawn.model, ...change } }
      expect(takenOverBy('d1', savedWith([edited]), drawn.model), JSON.stringify(change)).toBe('changed')
    }
  })

  it('says clean when what is kept differs only in the view or the sizes the canvas measured', () => {
    const drawn = stored('d1', 'Orders', [node('svc1', 'service')])
    noteAuthored(savedWith([drawn]))
    const measured = { ...drawn, savedAt: 2, viewport: { x: 10, y: 20, zoom: 1.5 }, model: { ...drawn.model, layout: { svc1: { x: 0, y: 0, w: 200, h: 79 } } } }
    expect(takenOverBy('d1', savedWith([measured]), measured.model)).toBe('clean')
  })
})

describe('telling work from what the canvas measured', () => {
  it('checks the drawing, name and place independently of the viewport', () => {
    const drawn = stored('d1', 'Orders', [node('svc1', 'service')])
    expect(carriesWork(drawn, { ...drawn, savedAt: 2 })).toBe(false)
    expect(carriesWork(drawn, { ...drawn, viewport: { x: 10, y: 20, zoom: 1.5 } })).toBe(false)
    expect(carriesWork(drawn, { ...drawn, name: 'Renamed' })).toBe(true)
    expect(carriesWork(drawn, { ...drawn, model: { ...drawn.model, nodes: [node('svc1', 'service'), node('db1', 'database')] } })).toBe(true)
    expect(carriesWork(drawn, undefined)).toBe(true)
    expect(carriesWork(undefined, undefined)).toBe(false)
  })
})

describe('telling one kept diagram from another', () => {
  it('answers for the same record whatever it was written from', () => {
    const one = stored('d1', 'Orders', [node('svc1', 'service')])
    expect(sameRecord(one, { ...one, savedAt: 999 })).toBe(true)
    expect(sameRecord(one, { ...one, name: 'Renamed' })).toBe(false)
    expect(sameRecord(one, { ...one, model: model([node('svc1', 'service'), node('db1', 'database')]) })).toBe(false)
    expect(sameRecord(undefined, undefined)).toBe(true)
    expect(sameRecord(one, undefined)).toBe(false)
  })
})

describe('the tab that fell behind', () => {
  it('puts a card over the page once, and says the save is not kept until the page is reloaded', () => {
    markStale('Orders', false)
    expect(isStale()).toBe(true)
    expect(useUi.getState().staleTab).toEqual({ name: 'Orders', deleted: false })
    expect(useUi.getState().saved).toBe('unsaved')

    markStale('Orders', true)
    expect(useUi.getState().staleTab).toEqual({ name: 'Orders', deleted: false })
  })

  it('warns as soon as another tab saves the diagram this one is working on', () => {
    const mine = savedWith([stored('d1', 'Orders', [node('svc1', 'service')])])
    noteAuthored(mine)
    useDiagram.getState().addBlock('mine', { x: 400, y: 0 })

    foreignSave(JSON.stringify(savedWith([stored('d1', 'Orders', [node('theirs', 'service')])])), { id: 'd1', name: 'Orders' })

    expect(isStale()).toBe(true)
    expect(useUi.getState().staleTab).toEqual({ name: 'Orders', deleted: false })
  })

  it('says nothing while what is on screen is only what was loaded, and nothing was drawn here', () => {
    noteAuthored(savedWith([stored('d1', 'Orders', [node('svc1', 'service')])]))
    // What is on screen is the model the tab opened with, so the foreign save takes nothing of ours.

    foreignSave(JSON.stringify(savedWith([stored('d1', 'Orders', [node('theirs', 'service')])])), { id: 'd1', name: 'Orders' })

    expect(isStale()).toBe(false)
    expect(useUi.getState().staleTab).toBeNull()
  })

  it('says nothing when another tab saved a different diagram', () => {
    noteAuthored(savedWith([stored('d1', 'Orders', [node('svc1', 'service')])]))
    useDiagram.getState().addBlock('mine', { x: 400, y: 0 })

    foreignSave(JSON.stringify(savedWith([stored('d1', 'Orders', [node('svc1', 'service')]), stored('d2', 'Stock', [node('sku1', 'service')])])), { id: 'd1', name: 'Orders' })

    expect(isStale()).toBe(false)
    expect(useUi.getState().staleTab).toBeNull()
  })
})

describe('the diagrams refuse to write for a tab that fell behind', () => {
  it('does not revert a second diagram edited while navigation waits for packs', async () => {
    const where = keeping()
    const first = stored('d1', 'Orders', [node('svc1', 'service')])
    const second = stored('d2', 'Stock', [node('sku1', 'service')])
    saveSaved(savedWith([first, second]), where)
    useDiagramStorage(where)
    openedOn('d1', 'Orders')
    const newer = JSON.stringify(savedWith([first, { ...second, name: 'Updated stock' }]))
    useDiagram.setState({ prepare: async () => where.setItem(STORAGE_KEY, newer) })

    await useDiagrams.getState().open('d2')

    expect(where.getItem(STORAGE_KEY)).toBe(newer)
    expect(useDiagrams.getState().id).toBe('d1')
    expect(isStale()).toBe(false)
  })

  it('does not drop an edit to the open diagram made while navigation waits for packs', async () => {
    const where = keeping()
    saveSaved(savedWith([stored('d1', 'Orders', [node('svc1', 'service')]), stored('d2', 'Stock', [node('sku1', 'service')])]), where)
    useDiagramStorage(where)
    openedOn('d1', 'Orders')
    useDiagram.setState({ prepare: async () => void useDiagram.getState().addBlock('database', { x: 400, y: 0 }) })

    await useDiagrams.getState().open('d2')

    expect(useDiagrams.getState().id).toBe('d1')
    expect(useDiagram.getState().model.nodes.map((one) => one.type)).toContain('database')
  })

  it('writes nothing over what another tab saved of the open diagram', () => {
    const where = keeping()
    saveSaved(savedWith([stored('d1', 'Orders', [node('svc1', 'service')])]), where)
    useDiagramStorage(where)
    openedOn('d1', 'Orders')

    // Another tab saves the same diagram, with a drawing of its own — behind this page's back, so it
    // goes into the storage without passing through this page's save.
    where.setItem(STORAGE_KEY, JSON.stringify(savedWith([stored('d1', 'Orders', [node('theirs', 'service')])])))

    const ok = useDiagrams.getState().applySaved(savedWith([stored('d1', 'Orders', [node('mine', 'service')])]))

    expect(ok).toBe(false)
    expect(isStale()).toBe(true)
    const keptNow = parseSaved(where.getItem(STORAGE_KEY)).saved as Saved
    expect(keptNow.diagrams[0]?.model.nodes.map((one) => one.id)).toEqual(['theirs'])
  })

  it('carries the newer version back when a landing writes what it has just read', () => {
    const where = keeping()
    saveSaved(savedWith([stored('d1', 'Orders', [node('svc1', 'service')])]), where)
    useDiagramStorage(where)
    openedOn('d1', 'Orders')

    // Another tab saved, and this tab opened the newer version: writing it back keeps it, and is no overwrite.
    where.setItem(STORAGE_KEY, JSON.stringify(savedWith([stored('d1', 'Orders', [node('theirs', 'service')])])))
    noteLoaded(parseSaved(where.getItem(STORAGE_KEY)).saved ?? null)

    const ok = useDiagrams.getState().applySaved(savedWith([stored('d1', 'Orders', [node('theirs', 'service')])]))

    expect(ok).toBe(true)
    expect(isStale()).toBe(false)
  })
})
