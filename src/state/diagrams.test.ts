import { compareWith } from '../canvas/comparisonMarks.ts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadSaved } from '../io/storage.ts'
import type { Saved, StorageLike } from '../io/storage.ts'
import { emptyModel } from '../model/defaults.ts'
import { DEFAULT_VIEWPORT, saveSaved } from '../io/storage.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { summariesOf } from '../io/diagrams.ts'
import { firebaseAuthIs } from '../io/firebaseAuth.ts'
import type { AuthApi } from '../io/firebaseAuth.ts'
import { shareFetchIs, shareServiceIs } from '../io/share.ts'
import { originOf } from './teamLinks.ts'
import type { Origin } from './teamLinks.ts'
import { edge, model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { MAX_RESOURCE_FILE_BYTES } from '../io/resources/resourceFile.ts'
import { childOfBlock, descendantIds, treeProblems } from '../io/systems.ts'
import { guardTree } from './diagrams.ts'
import { useUi } from './ui.ts'
import { createDiagramsState, currentSystemId, diagramsWithLive, keptSaved, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { stepBackAny, stepForwardAny } from './structural.ts'
import { defaultFrameSpot } from '../canvas/defaultFrameSpot.ts'
import { startSizeOf } from '../model/blockText.ts'
import { requestRemoval } from '../canvas/remove.ts'
import { NOT_KEPT } from '../io/storage.ts'
import { saveOpen } from './saving.ts'
import { createInitialState, useDiagram } from './store.ts'
import { keepUndo, useUndoStorage } from './undoKeeper.ts'

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

const now = () => useDiagrams.getState()

/** The stand-in for the browser's storage, which the tests look into directly. */
let storage: StorageLike
const savedNow = () => loadSaved(storage).saved as Saved

/** A Firebase sign-in the tests can count on, the way the team-link opens meet it. */
function auth(over: Partial<AuthApi> = {}): AuthApi {
  return {
    available: true,
    signInWithGithub: async () => null,
    async signInWithGoogle() {
      return { uid: 'user-1', email: 'a@example.com', hd: 'example.com' }
    },
    async signOut() {},
    current: () => ({ uid: 'user-1', email: 'a@example.com', hd: 'example.com' }),
    async idToken() {
      return 'token'
    },
    whenChanged: () => () => {},
    ...over,
  }
}

beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  storage = fakeStorage()
  useDiagramStorage(storage)
  useUndoStorage(fakeStorage())
  useDiagrams.setState(createDiagramsState(), true)
  useUi.setState({ viewOnly: false, viewOnlyChosen: false, presenting: null })
})

describe('the diagrams kept in this browser', () => {
  it('adopts the diagram the app started with', () => {
    now().adopt({ id: 'd1', name: 'Orders', viewport: { x: 1, y: 2, zoom: 3 }, listing: [{ id: 'd1', name: 'Orders', savedAt: 5 }] })

    expect({ id: now().id, name: now().name, viewport: now().viewport, listing: now().listing }).toEqual({
      id: 'd1',
      name: 'Orders',
      viewport: { x: 1, y: 2, zoom: 3 },
      listing: [{ id: 'd1', name: 'Orders', savedAt: 5 }],
    })
  })

  it('starts a new diagram with core alone, empty, and with a name of its own', async () => {
    now().adopt({ id: 'd1', name: 'Orders', viewport: null, listing: [{ id: 'd1', name: 'Orders', savedAt: 1 }] })
    const pack = { id: 'privacy', version: '1.0.0' }
    await useDiagram.getState().open({ ...emptyModel(), packs: [{ id: 'core', version: '1.0.0' }, pack], nodes: [node('svc1', 'service')] })

    // A pack belongs to the diagram it was switched on for: a new one does not quietly carry it over.
    await now().create()

    expect(now().id).not.toBe('d1')
    expect(now().name).toBe('Untitled system overview')
    expect(useDiagram.getState().model.nodes).toEqual([])
    expect(useDiagram.getState().model.packs.map((ref) => ref.id)).toEqual(['core'])
    expect(now().listing.map((diagram) => diagram.name)).toEqual(['Orders', 'Untitled system overview'])
    expect(now().viewport).toBeNull()
  })

  it('gives two new systems in a row different names', async () => {
    await now().create()
    await now().create()

    expect(now().listing.map((diagram) => diagram.name)).toEqual(['Untitled system overview', 'Untitled system (2) overview'])
  })

  it('opens another diagram with its view where it was left, and saves the open one first', async () => {
    const flush = vi.fn()
    useDiagrams.setState({ flush })
    await now().importModel(model([node('svc1', 'service')]), 'Orders')
    now().setViewport({ x: 100, y: 50, zoom: 0.8 })
    await now().importModel(model([node('db1', 'database')]), 'Lake')
    now().setViewport({ x: -20, y: 60, zoom: 1.5 })
    flush.mockClear()

    await now().open(now().listing[0]!.id)

    expect(flush).toHaveBeenCalled()
    expect(useDiagram.getState().model.nodes.map((n) => n.id)).toEqual(['svc1'])
    expect(now().name).toBe('Orders')
    expect(now().viewport).toEqual({ x: 100, y: 50, zoom: 0.8 })
    expect(savedNow().open).toBe(now().id)
  })

  it('renames the open diagram, here and in what is saved', async () => {
    await now().importModel(model([]), 'Orders')

    now().rename('Orders, second draft')

    expect(now().name).toBe('Orders, second draft')
    expect(savedNow().diagrams[0]?.name).toBe('Orders, second draft')
    expect(now().listing[0]?.name).toBe('Orders, second draft')
  })

  it('renames the diagram named by id, not the one open', async () => {
    await now().importModel(model([]), 'Orders')
    await now().importModel(model([]), 'Lake')
    const orders = now().listing.find((summary) => summary.name === 'Orders')!

    now().rename('Orders, second draft', orders.id)

    expect(now().name).toBe('Lake')
    expect(savedNow().diagrams.find((diagram) => diagram.id === orders.id)?.name).toBe('Orders, second draft')
    expect(savedNow().diagrams.find((diagram) => diagram.id === now().id)?.name).toBe('Lake')
    expect(now().listing.find((summary) => summary.id === orders.id)?.name).toBe('Orders, second draft')
  })

  it('copies the system the open diagram stands at the top of, and opens the top of the copy', async () => {
    await now().importModel(model([node('svc1', 'service', { instances: 3 })]), 'Orders')
    now().setViewport({ x: 5, y: 6, zoom: 0.7 })

    await now().duplicateSystem()

    expect(now().name).toBe('Orders (2) overview')
    expect(useDiagram.getState().model.nodes[0]?.props.instances).toBe(3)
    expect(new Set(now().listing.map((diagram) => diagram.id)).size).toBe(2)
  })

  it('removes the diagram asked for, opening the next one, and keeps the rest', async () => {
    await now().importModel(model([node('svc1', 'service')]), 'Orders')
    await now().zoomIn('svc1')
    await now().importModel(model([node('db1', 'database')]), 'Lake')
    const child = now().listing.find((diagram) => diagram.name === 'svc1, inside')!

    await now().remove(child.id)

    expect(now().listing.map((diagram) => diagram.name)).toEqual(['Orders', 'Lake'])
    expect(savedNow().diagrams.map((diagram) => diagram.name)).toEqual(['Orders', 'Lake'])
  })

  it('removing the one that is open opens the diagram it hangs from, with its content', async () => {
    await now().importModel(model([node('svc1', 'service')]), 'Orders')
    await now().zoomIn('svc1')

    await now().remove()

    expect(now().name).toBe('Orders')
    expect(useDiagram.getState().model.nodes.map((n) => n.id)).toEqual(['svc1'])
    expect(now().listing.map((diagram) => diagram.name)).toEqual(['Orders'])
  })

  it('keeps the only diagram of a system when it is asked to go: the system is the way', async () => {
    await now().importModel(model([node('svc1', 'service')]), 'Orders')
    const before = savedNow()

    await now().remove()

    expect(savedNow()).toEqual(before)
    expect(useUi.getState().toasts.map((toast) => toast.message)).toContain('Delete the system instead — its overview is never removed on its own.')
  })

  it('reads a diagram from a file as a new diagram named after the file', async () => {
    const file = { name: 'payments.json', text: async () => JSON.stringify(model([node('svc1', 'service')])) } as unknown as File

    expect(await now().importFile(file)).toBe(true)

    expect(now().name).toBe('payments')
    expect(useDiagram.getState().model.nodes.map((n) => n.id)).toEqual(['svc1'])
    expect(now().listing.map((diagram) => diagram.name)).toEqual(['payments'])
  })

  it('says no when the file is not a diagram, and changes nothing', async () => {
    await now().importModel(model([node('svc1', 'service')]), 'Orders')
    const file = { name: 'notes.json', text: async () => '{ "shopping": ["milk"] }' } as unknown as File

    expect(await now().importFile(file)).toBe(false)

    expect(now().name).toBe('Orders')
    expect(now().listing).toHaveLength(1)
  })

  it('refuses a file over 5 MiB before reading it, and leaves the open diagram alone', async () => {
    await now().importModel(model([node('svc1', 'service')]), 'Orders')
    const before = [savedNow(), useDiagram.getState().model, useDiagram.getState().history]
    const big = {
      name: 'huge.json',
      size: MAX_RESOURCE_FILE_BYTES + 1,
      text: async () => {
        throw new Error('an oversized file must be refused before its text is read')
      },
    } as unknown as File

    useUi.getState().clearToasts()
    expect(await now().importFile(big)).toBe(false)

    expect([savedNow(), useDiagram.getState().model, useDiagram.getState().history]).toEqual(before)
    expect(useUi.getState().toasts.at(-1)?.message).toBe('"huge.json" is larger than 5 MiB.')
    expect(useUi.getState().toasts.at(-1)?.detail).toBe('Open a smaller diagram.')
  })

  it('refuses a file with more than twenty block types without touching anything, and opens a corrected copy', async () => {
    const defining = (count: number, type: string) => ({
      ...model([node('svc1', type)]),
      blocks: Array.from({ length: count }, (_, at) => ({ type: `own${at + 1}`, label: `Own ${at + 1}`, extends: 'database', category: 'Data', colour: '#4F6BED' })),
    })
    const file = (value: object) => ({ name: 'archive.json', text: async () => JSON.stringify(value) }) as unknown as File
    await now().importModel(model([node('svc1', 'service')]), 'Orders')
    const before = [savedNow(), useDiagram.getState().model, useDiagram.getState().history]

    // Alone, and as the second diagram of a bundle.
    for (const oversized of [defining(21, 'own21'), { diagrams: [{ id: 'a', name: 'First', model: model([node('svc1', 'service')]) }, { id: 'b', name: 'Second', model: defining(21, 'own21') }] }]) {
      useUi.setState({ toasts: [] })
      expect(await now().importFile(file(oversized))).toBe(false)
      expect([savedNow(), useDiagram.getState().model, useDiagram.getState().history]).toEqual(before)
      expect(useUi.getState().toasts).toEqual([expect.objectContaining({ tone: 'error', detail: expect.stringContaining('Own 21 (own21), used by 1 block'), returnFocusTo: expect.any(String) })])
    }

    expect(await now().importFile(file(defining(20, 'own20')))).toBe(true)
    expect(useDiagram.getState().model.blocks).toHaveLength(20)
    expect(useDiagram.getState().model.nodes[0]?.type).toBe('own20')
  })
})

describe('a block that opens another diagram', () => {
  /* A lake whose collector has a detail diagram beneath it; beneath the detail's third block hangs a deeper one. */
  const linked = async () => {
    const lake = stored('lake', 'Lake', [node('svc1', 'service')], { systemId: 'sys', viewport: { x: 100, y: 50, zoom: 0.8 }, savedAt: 1 })
    const detail = stored('detail', 'Detail', [node('svc2', 'service'), node('svc3', 'service')], {
      systemId: 'sys',
      parent: { diagramId: 'lake', blockId: 'svc1' },
      viewport: { x: 7, y: 8, zoom: 0.9 },
      savedAt: 2,
    })
    const deeper = stored('deeper', 'Deeper', [node('cache1', 'cache')], { systemId: 'sys', parent: { diagramId: 'detail', blockId: 'svc3' }, savedAt: 3 })
    const saved = savedWith([lake, detail, deeper], { systems: { sys: systemRecord('sys', 'Lake', 'lake') }, open: 'lake' })
    saveSaved(saved, storage)
    now().adopt({ id: 'lake', name: 'Lake', viewport: lake.viewport, listing: summariesOf(saved) })
    await useDiagram.getState().open(lake.model)
    return { lake: 'lake', detail: 'detail', deeper: 'deeper' }
  }

  it('opens the diagram a block opens at the view it was left at, and remembers the way back', async () => {
    const { detail, lake } = await linked()

    expect(await now().openFrom('svc1')).toBe(true)

    expect(now().id).toBe(detail)
    expect(now().name).toBe('Detail')
    // A child seen before comes back at the view it was left at; one never seen is fitted anew (navPhase4).
    expect(now().viewport).toEqual({ x: 7, y: 8, zoom: 0.9 })
    expect(now().trail).toEqual([{ diagram: lake, name: 'Lake', block: 'svc1' }])
    expect(savedNow().open).toBe(detail)
  })

  it('goes back to the diagram above with its view where it was left, and the block that opened the other one selected', async () => {
    const { lake } = await linked()
    await now().openFrom('svc1')
    now().setViewport({ x: 0, y: 0, zoom: 0.5 })

    await now().back()

    expect(now().id).toBe(lake)
    expect(now().viewport).toEqual({ x: 100, y: 50, zoom: 0.8 })
    expect(now().trail).toEqual([])
    expect(useUi.getState().selected).toEqual({ nodes: ['svc1'], edges: [] })
  })

  it('goes back over several diagrams at once to the one named', async () => {
    const { lake } = await linked()
    await now().openFrom('svc1')
    await now().openFrom('svc3')
    expect(now().trail.map((stop) => stop.name)).toEqual(['Lake', 'Detail'])

    await now().back(lake)

    expect(now().name).toBe('Lake')
    expect(now().trail).toEqual([])
    expect(useUi.getState().selected.nodes).toEqual(['svc1'])
  })

  it('says no, and stays, when the diagram a block opens is not kept in this browser', async () => {
    await now().importModel(model([{ ...node('svc1', 'service'), opens: 'elsewhere' }]), 'Lake')

    expect(await now().openFrom('svc1')).toBe(false)

    expect(now().name).toBe('Lake')
    expect(now().trail).toEqual([])
  })

  it('opens a diagram from the list with the way the tree names, visits or no visits', async () => {
    const { lake, detail } = await linked()
    await now().openFrom('svc1')

    await now().open(lake)
    // The root's way is nothing, and the detail's is what the tree says, not the jumps just made.
    expect(now().trail).toEqual([])
    await now().open(detail)

    expect(now().trail).toEqual([{ diagram: 'lake', name: 'Lake', block: 'svc1' }])
  })

  it('takes a diagram out of the trail when it is removed, there and in what is kept', async () => {
    const { detail } = await linked()
    await now().openFrom('svc1')
    await now().openFrom('svc3')
    expect(now().trail.map((stop) => stop.name)).toEqual(['Lake', 'Detail'])

    await now().remove(detail)

    // The way back went with what was removed, and what is on show is the top of the system.
    expect(now().trail).toEqual([])
    expect(savedNow().trail).toEqual([])
    expect(now().id).toBe('lake')
  })

  it('keeps the way back with the open diagram, so a reload finds it', async () => {
    await linked()
    await now().openFrom('svc1')

    expect(savedNow().trail).toEqual([{ diagram: 'lake', name: 'Lake', block: 'svc1' }])
    // What a reload starts from: the way back as it was kept, with the open diagram.
    const saved = savedNow()
    useDiagrams.setState(createDiagramsState(), true)
    now().adopt({ id: saved.open!, name: 'Detail', viewport: null, listing: summariesOf(saved), trail: saved.trail })

    expect(now().trail).toEqual([{ diagram: 'lake', name: 'Lake', block: 'svc1' }])
    await now().back()
    expect(now().id).toBe('lake')
    expect(savedNow().trail).toEqual([])
  })

  it('keeps the way the tree names for a diagram opened from the list, there and in what is kept', async () => {
    const { deeper } = await linked()
    await now().openFrom('svc1')

    await now().open(deeper)

    const way = [{ diagram: 'lake', name: 'Lake', block: 'svc1' }, { diagram: 'detail', name: 'Detail', block: 'svc3' }]
    expect(now().trail).toEqual(way)
    expect(savedNow().trail).toEqual(way)
  })

  it('says so when a diagram on the way back is no longer kept here', async () => {
    await linked()
    await now().openFrom('svc1')
    await now().openFrom('svc3')
    // The detail was removed from another tab while this one is in the deeper diagram; everything beneath went with it.
    const saved = savedNow()
    saveSaved({ ...saved, open: 'deeper', diagrams: saved.diagrams.filter((diagram) => diagram.id !== 'detail' && diagram.id !== 'deeper') }, storage)

    await now().back()

    expect(now().name).toBe('Deeper')
    expect(now().trail).toEqual([{ diagram: 'lake', name: 'Lake', block: 'svc1' }])
    expect(useUi.getState().toasts.at(-1)?.message).toBe('The diagram "Detail" is no longer kept in this browser.')
    // The list says what is kept, with the diagram this tab still has on screen among it until its own save is refused.
    expect(now().listing.map((diagram) => diagram.name)).toEqual(['Lake', 'Deeper'])
  })

  it('does not open a diagram a second time while the first opening is still being read', async () => {
    const { detail } = await linked()
    // Two clicks on a marker in quick succession, the second before the first has finished.
    const first = now().openFrom('svc1')
    const second = await now().openFrom('svc1')
    await first

    expect(second).toBe(false)
    expect(now().id).toBe(detail)
    expect(now().trail).toHaveLength(1)
  })

  it('takes everything beneath with a diagram that is removed, and keeps the tree standing', async () => {
    const { lake } = await linked()
    // The lake is open; the detail and the deeper one beneath it go with it.
    await now().remove('detail')

    const kept = savedNow()
    expect(kept.diagrams.map((diagram) => diagram.id)).toEqual([lake])
    expect(treeProblems(kept)).toEqual([])
    expect(kept.systems['sys']?.rootDiagramId).toBe(lake)
    expect(now().id).toBe(lake)
  })

  it('refuses when the diagram removed is the root of the only system', async () => {
    await linked()
    // The lake is open, and it is the system's root.
    const before = savedNow()

    await now().remove('lake')

    expect(savedNow()).toEqual(before)
    expect(useUi.getState().toasts.map((toast) => toast.message)).toContain('Delete the system instead — its overview is never removed on its own.')
  })

  it('does not make the link going an undo step of its own', async () => {
    const { detail } = await linked()
    useDiagram.getState().updateBlock('svc1', { name: 'Collector' })

    await now().remove(detail)
    useDiagram.getState().undo()

    // Undo goes back to the change made before: the renaming.
    expect(useDiagram.getState().model.nodes[0]?.name).toBe('svc1')
  })
})

describe('zooming into a block', () => {
  /* A collector fed by a CRM, feeding a store. */
  const lake = async () => {
    await now().importModel(
      model([node('crm', 'externalSystem'), node('svc1', 'service'), node('db1', 'database')], [edge('crm', 'svc1', {}, 'e1'), edge('svc1', 'db1', {}, 'e2')]),
      'Lake',
    )
    return now().id
  }

  it('makes the inside of a block: named after it, in the same system, hanging from it, opened at once', async () => {
    const from = await lake()

    await now().zoomIn('svc1')

    expect(now().name).toBe('svc1, inside')
    expect(now().trail).toEqual([{ diagram: from, name: 'Lake', block: 'svc1' }])
    // The frame alone: what feeds the block and what it feeds stay where they are.
    expect(useDiagram.getState().model.nodes.map((block) => block.type)).toEqual(['group'])
    const made = savedNow().diagrams.find((diagram) => diagram.id === now().id)
    expect(made?.parent).toEqual({ diagramId: from, blockId: 'svc1' })
    expect(made?.systemId).toBe(savedNow().diagrams.find((diagram) => diagram.id === from)?.systemId)
    // The block carries the mark that opens the new diagram.
    expect(savedNow().diagrams.find((diagram) => diagram.id === from)?.model.nodes.find((block) => block.id === 'svc1')?.opens).toBe(now().id)
    // The packs the parent runs with are the packs the child runs with.
    expect(made?.model.packs).toEqual(savedNow().diagrams.find((diagram) => diagram.id === from)?.model.packs)
  })

  it('keeps default keyboard additions in the child frame across undo and reopening', async () => {
    await lake()
    await now().zoomIn('svc1')
    const frame = useDiagram.getState().model.nodes[0]!.id
    const add = (type: string, from?: string) => {
      const state = useDiagram.getState()
      const at = defaultFrameSpot(state.model, startSizeOf(state.model, state.packs, type), from)
      expect(at).toBeDefined()
      return state.addBlock(type, at!, from)
    }
    const orders = add('service')
    const database = add('database', orders)
    useDiagram.getState().undo()
    expect(useDiagram.getState().model.nodes.map((item) => item.id)).toEqual([frame, orders])
    useDiagram.getState().redo()
    await now().back()
    await now().zoomIn('svc1')
    const reopened = useDiagram.getState().model
    expect(reopened.nodes.filter((item) => item.parent === frame).map((item) => item.id)).toEqual([orders, database])
    expect(reopened.edges).toMatchObject([{ from: orders, to: database }])
  })

  it('opens the inside a block already has rather than making a second one', async () => {
    const from = await lake()
    await now().zoomIn('svc1')
    const first = now().id
    await now().back()

    await now().zoomIn('svc1')

    expect(now().id).toBe(first)
    expect(now().trail).toEqual([{ diagram: from, name: 'Lake', block: 'svc1' }])
    expect(savedNow().diagrams).toHaveLength(2)
  })

  it('makes one child however fast the ask comes twice', async () => {
    await lake()

    await Promise.all([now().zoomIn('svc1'), now().zoomIn('svc1')])

    expect(savedNow().diagrams).toHaveLength(2)
  })

  it('yields a name no other diagram of the system has', async () => {
    await lake()
    now().rename('svc1, inside')

    await now().zoomIn('svc1')

    expect(now().name).toBe('svc1, inside (2)')
  })

  it('is one undoable action: the step back takes the child, unmarks the block, and lands on the parent', async () => {
    const from = await lake()
    await now().zoomIn('svc1')
    const childId = now().id

    await stepBackAny()

    expect(savedNow().diagrams.map((diagram) => diagram.id)).toEqual([from])
    expect(savedNow().diagrams.find((diagram) => diagram.id === from)?.model.nodes.find((block) => block.id === 'svc1')?.opens).toBeUndefined()
    expect(now().id).toBe(from)

    await stepForwardAny()

    expect(savedNow().diagrams.find((diagram) => diagram.id === childId)?.parent).toEqual({ diagramId: from, blockId: 'svc1' })
    expect(now().id).toBe(childId)
  })

  it('a child that has been drawn in stays when its step back comes, even after the drawing itself is undone', async () => {
    const from = await lake()
    await now().zoomIn('svc1')
    useDiagram.getState().addBlock('service', { x: 0, y: 0 })

    await stepBackAny()
    expect(useDiagram.getState().model.nodes).toHaveLength(1)

    await stepBackAny()
    expect(now().id).toBe(from)
    expect(savedNow().diagrams).toHaveLength(2)
    expect(savedNow().diagrams.find((diagram) => diagram.id === from)?.model.nodes.find((block) => block.id === 'svc1')?.opens).toBeDefined()
  })

  it('does nothing for a block that is not in the diagram', async () => {
    await lake()

    await now().zoomIn('nope')

    expect(now().listing).toHaveLength(1)
  })
})

describe('the integrity of the tree', () => {
  /** A system whose root holds one block with an inside, and one without. */
  const home = async () => {
    await now().create('Orders')
    const rootId = now().id
    useDiagram.getState().addBlock('service', { x: 0, y: 0 })
    await now().zoomIn('svc1')
    const childId = now().id
    await now().back()
    return { rootId, childId }
  }

  it('a pasted copy of a block has no inside, here or anywhere', async () => {
    const { rootId, childId } = await home()
    const clip = useDiagram.getState().copy(['svc1'])
    void childId

    const result = useDiagram.getState().paste(clip, undefined, false)

    const kept = savedNow()
    // One new diagram appeared with the paste: none. The new block hangs from nothing.
    expect(kept.diagrams).toHaveLength(2)
    expect(childOfBlock(rootId, result.nodeIds[0]!, kept.diagrams)).toBeUndefined()
  })

  it('a block whose inside was taken with it pastes back with no stale way in', async () => {
    const { rootId } = await home()
    // The ask is answered: the block and its inside go together. What was copied comes back as a block alone.
    const clip = useDiagram.getState().copy(['svc1'])
    await now().removeBlocksCascade(['svc1'], [])

    const result = useDiagram.getState().paste(clip, undefined, true)

    expect(childOfBlock(rootId, result.nodeIds[0]!, savedNow().diagrams)).toBeUndefined()
    // No block carries the old field either: nothing points at a diagram that is not there.
    expect(useDiagram.getState().model.nodes.every((node) => node.opens === undefined)).toBe(true)
  })

  it('renaming a parent block renames no diagram, and the map says the new name at once', async () => {
    const { rootId, childId } = await home()
    const nameBefore = savedNow().diagrams.find((diagram) => diagram.id === childId)!.name

    useDiagram.getState().updateBlock('svc1', { name: 'Payment API v2' })

    expect(savedNow().diagrams.find((diagram) => diagram.id === childId)!.name).toBe(nameBefore)
    void rootId
  })

  it('a change that would put a diagram inside itself is refused, with a word', async () => {
    const { rootId, childId } = await home()
    // The root is moved under its own descendant: a circle.
    const before = savedNow()

    now().setChildBlock(rootId, childId, 'x1')

    expect(savedNow()).toEqual(before)
    expect(useUi.getState().toasts.map((toast) => toast.message)).toContain('That would put a diagram inside itself, so it was not moved.')
    void rootId
  })

  it('cancelling an ask leaves what is kept byte for byte', async () => {
    const { rootId } = await home()
    useUi.getState().select({ nodes: ['svc1'], edges: [] })
    const textBefore = storage.getItem('sruja')

    requestRemoval(['svc1'], [])
    useUi.getState().setDeleting(null)

    expect(storage.getItem('sruja')).toBe(textBefore)
    expect(useDiagram.getState().model.nodes.some((node) => node.id === 'svc1')).toBe(true)
    void rootId
  })

  it('a browser that cannot keep anything is told so, and the app does not fall over', async () => {
    const { rootId } = await home()
    // A second block with no inside yet: its zoom-in is the one that has to create and keep a child.
    useDiagram.getState().addBlock('service', { x: 0, y: 300 })
    now().updateStoredModel(rootId, useDiagram.getState().model)
    const full: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: () => undefined,
    }
    useDiagramStorage(full)

    await expect(now().zoomIn('svc2')).resolves.not.toThrow()
    // The keeper refused, so nothing happened: the visitor stays on the parent, no child was made,
    // and the keeper's word is said with the way out.
    expect(now().name).toBe('Orders overview')
    expect(savedNow().diagrams).toHaveLength(2)
    expect(useUi.getState().toasts.some((toast) => toast.message === NOT_KEPT)).toBe(true)
  })

  it('nothing changes while the diagram is only looked at, or while a talk is on', async () => {
    const { rootId, childId } = await home()
    const before = savedNow()
    useUi.setState({ viewOnly: true })

    await now().zoomIn('svc1')
    await now().deleteDiagrams([childId])
    await now().deleteSystem(rootId === '' ? 'nope' : Object.keys(savedNow().systems)[0]!)
    await now().removeBlocksCascade(['svc1'], [])

    expect(savedNow()).toEqual(before)
    useUi.setState({ viewOnly: false, presenting: { id: 'talk', at: 0 } as never })

    await now().zoomIn('svc1')
    await now().deleteDiagrams([childId])
    await now().duplicateSystem()
    await now().create('Another')

    expect(savedNow()).toEqual(before)
    useUi.setState({ presenting: null })
  })

  /** What is kept now of the diagrams kept before. Leaving a diagram saves it again, so its time is left out. */
  const keptOf = (before: Saved) =>
    before.diagrams.map(({ id }) => {
      const { savedAt: _at, ...rest } = savedNow().diagrams.find((diagram) => diagram.id === id)!
      return rest
    })

  // A phone opens every diagram to be looked at, and both of these make a diagram beside it.
  it('makes a new system while a diagram is only looked at, ready to be drawn in, and leaves that diagram as it was', async () => {
    await home()
    const before = savedNow()
    useUi.setState({ viewOnly: true, viewOnlyChosen: false })

    await now().create('Another')

    expect(now().name).toBe('Another overview')
    expect(useUi.getState().viewOnly).toBe(false)
    // A window made wider or narrower does not take the editing away again.
    useUi.getState().followPhone(true)
    expect(useUi.getState().viewOnly).toBe(false)
    expect(keptOf(before)).toEqual(before.diagrams.map(({ savedAt: _at, ...rest }) => rest))
  })

  it('duplicates a system while it is only looked at, and opens the copy to be looked at too', async () => {
    const { rootId } = await home()
    // Both of its diagrams are left as they are; the copy is opened at its own top.
    await now().open(rootId)
    const before = savedNow()
    useUi.setState({ viewOnly: true })

    await now().duplicateSystem()

    expect(savedNow().diagrams).toHaveLength(before.diagrams.length * 2)
    expect(now().id).not.toBe(rootId)
    expect(useUi.getState().viewOnly).toBe(true)
    expect(keptOf(before)).toEqual(before.diagrams.map(({ savedAt: _at, ...rest }) => rest))
  })
})

describe('deleting a system', () => {
  /** Three systems; the second holds a two-deep tree and is the one deleted. */
  const three = async () => {
    const one = systemRecord('s1', 'Alpha', 'a1', { updatedAt: '2026-12-16T01:00:00.000Z' })
    const two = systemRecord('s2', 'Payments', 'p1', { updatedAt: '2026-12-16T03:00:00.000Z' })
    const threeRecord = systemRecord('s3', 'Gamma', 'g1', { updatedAt: '2026-12-16T02:00:00.000Z' })
    const a1 = stored('a1', 'Alpha overview', [node('a11', 'service')], { systemId: 's1' })
    const p1 = stored('p1', 'Payments overview', [node('p11', 'service')], { systemId: 's2' })
    const p2 = stored('p2', 'Payment API, inside', [node('p21', 'service')], { systemId: 's2', parent: { diagramId: 'p1', blockId: 'p11' } })
    const g1 = stored('g1', 'Gamma overview', [node('g11', 'service')], { systemId: 's3' })
    saveSaved(savedWith([a1, p1, p2, g1], { systems: { s1: one, s2: two, s3: threeRecord }, open: 'p2', lastOpenedSystemId: 's2' }), storage)
    useDiagrams.setState(createDiagramsState(), true)
    await now().adopt({ id: 'p2', name: 'Payment API, inside', viewport: { x: 4, y: 5, zoom: 2 }, listing: summariesOf(savedNow()) })
    await useDiagram.getState().open(savedNow().diagrams.find((diagram) => diagram.id === 'p2')!.model)
    return { two, p1, p2 }
  }

  it('takes the system whole, leaves the others untouched, and opens a survivor', async () => {
    const { two, p1, p2 } = await three()
    const before = savedNow()
    void p1
    void p2

    await now().deleteSystem('s2')

    const kept = savedNow()
    expect(kept.diagrams.map((diagram) => diagram.id)).toEqual(['a1', 'g1'])
    // The system never touched by the visit is exactly as it was; the one opened now carries only
    // the visitor's mark — where they were last, and when.
    expect(kept.systems.s1).toEqual(before.systems.s1)
    expect(kept.systems.s3?.lastOpenedDiagramId).toBe('g1')
    expect(treeProblems(kept)).toEqual([])
    // The visitor stands in a system that survived — the one visited most recently.
    const openSystem = savedNow().diagrams.find((diagram) => diagram.id === now().id)?.systemId
    expect(openSystem).toBe('s3')
    expect(kept.diagrams.find((diagram) => diagram.id === 'g1')).toEqual(before.diagrams.find((diagram) => diagram.id === 'g1'))
    void two

    await stepBackAny()
    const back = savedNow()
    // The system comes back whole: its name, its top, and every diagram with its contents.
    expect(back.systems.s2?.name).toBe('Payments')
    expect(back.systems.s2?.rootDiagramId).toBe('p1')
    expect([...back.diagrams.map((diagram) => diagram.id)].sort()).toEqual(['a1', 'g1', 'p1', 'p2'])
    // The stamp of the last save and the view the visitor had left move; everything else holds.
    const { savedAt: _gone, viewport: _view, ...restored } = back.diagrams.find((diagram) => diagram.id === 'p2')!
    const { savedAt: _was, viewport: _had, ...original } = before.diagrams.find((diagram) => diagram.id === 'p2')!
    expect(restored).toEqual(original)
    expect(back.diagrams.find((diagram) => diagram.id === 'p2')!.viewport).toEqual({ x: 4, y: 5, zoom: 2 })
    // The visitor is back where the deletion found them, with the view they had.
    expect(now().id).toBe('p2')
    expect(now().viewport).toEqual({ x: 4, y: 5, zoom: 2 })

    await stepForwardAny()
    expect(savedNow().diagrams.map((diagram) => diagram.id)).toEqual(['a1', 'g1'])
  })

  it('leaves an Untitled system when the last one goes', async () => {
    const { two } = await three()
    await now().deleteSystem('s1')
    await now().deleteSystem('s3')

    await now().deleteSystem('s2')

    const kept = savedNow()
    expect(Object.keys(kept.systems)).toHaveLength(1)
    const only = Object.values(kept.systems)[0]!
    expect(only.name).toBe('Untitled system')
    expect(kept.diagrams).toHaveLength(1)
    expect(kept.diagrams[0]!.name).toBe('Untitled system overview')
    expect(kept.diagrams[0]!.systemId).toBe(only.id)
    void two
  })

  it('changes nothing for a system that is not kept', async () => {
    const before = savedNow()

    await now().deleteSystem('nope')

    expect(savedNow()).toEqual(before)
  })
})

describe('cascading deletion', () => {
  /** A root with two children; the first of them holds a child of its own. The root is open. */
  const tree = async () => {
    const system = systemRecord('s1', 'Payments', 'r')
    // A third block of the parent opens the other branch's diagram, the way an old link does.
    const r = stored('r', 'Payments overview', [node('api', 'service'), node('db', 'database'), { ...node('link', 'service'), opens: 'c2' }], { systemId: 's1' })
    const c1 = stored('c1', 'Payment API, inside', [node('auth', 'service')], { systemId: 's1', parent: { diagramId: 'r', blockId: 'api' } })
    const c2 = stored('c2', 'Ledger, inside', [node('ledger1', 'database')], { systemId: 's1', parent: { diagramId: 'r', blockId: 'db' } })
    const c3 = stored('c3', 'Authorization, inside', [node('scan', 'service')], { systemId: 's1', parent: { diagramId: 'c1', blockId: 'auth' } })
    saveSaved(savedWith([r, c1, c2, c3], { systems: { s1: system }, open: 'r' }), storage)
    useDiagrams.setState(createDiagramsState(), true)
    await now().adopt({ id: 'r', name: 'Payments overview', viewport: null, listing: summariesOf(savedNow()) })
    await useDiagram.getState().open(savedNow().diagrams.find((diagram) => diagram.id === 'r')!.model)
    return { r, c1, c2, c3 }
  }

  it('takes a diagram and everything beneath it, and nothing else', async () => {
    const { r, c1, c3 } = await tree()

    await now().deleteDiagrams([c1.id])

    const kept = savedNow()
    expect(kept.diagrams.map((diagram) => diagram.id)).toEqual(['r', 'c2'])
    // The parent keeps its drawing, minus the mark on the block that hung the inside.
    expect(kept.diagrams.find((diagram) => diagram.id === 'r')!.model).toEqual(r.model)
    expect(treeProblems(kept)).toEqual([])

    await stepBackAny()
    const back = savedNow()
    // Everything is back; where it stands in the list is not the point.
    expect([...back.diagrams.map((diagram) => diagram.id)].sort()).toEqual(['c1', 'c2', 'c3', 'r'])
    expect(back.diagrams.find((diagram) => diagram.id === c1.id)).toEqual(c1)
    expect(back.diagrams.find((diagram) => diagram.id === c3.id)).toEqual(c3)

    await stepForwardAny()
    expect(savedNow().diagrams.map((diagram) => diagram.id)).toEqual(['r', 'c2'])
    void c3
  })

  it('brings back the whole subtree with ids, contents and views whole, and the visitor where they stood', async () => {
    const { c1 } = await tree()
    // The visitor stands at the bottom of the subtree when the ask comes.
    await now().open('c3')
    const marked = { ...c1, viewport: { x: 12, y: 34, zoom: 1.25 } as const, model: { ...c1.model, dismissed: ['ask:x'] } }
    const keptNow = savedNow()
    saveSaved({ ...keptNow, diagrams: keptNow.diagrams.map((diagram) => (diagram.id === 'c1' ? marked : diagram)) }, storage)

    await now().deleteDiagrams([c1.id])
    expect(now().id).toBe('r')

    await stepBackAny()
    expect(now().id).toBe('c3')
    const back = savedNow().diagrams.find((diagram) => diagram.id === 'c1')!
    expect(back).toEqual(marked)

    await stepForwardAny()
    expect(now().id).toBe('r')
  })

  it('a step back brings back the marks swept from the diagrams that stayed', async () => {
    const { c2 } = await tree()

    await now().deleteDiagrams([c2.id])

    // The link that opened the taken diagram is swept from the parent that stayed.
    expect(savedNow().diagrams.find((diagram) => diagram.id === 'r')?.model.nodes.find((one) => one.id === 'link')?.opens).toBeUndefined()

    await stepBackAny()
    expect(savedNow().diagrams.find((diagram) => diagram.id === 'r')?.model.nodes.find((one) => one.id === 'link')?.opens).toBe('c2')

    await stepForwardAny()
    expect(savedNow().diagrams.find((diagram) => diagram.id === 'r')?.model.nodes.find((one) => one.id === 'link')?.opens).toBeUndefined()
  })

  it('refuses a root of a system, whatever way the ask arrives', async () => {
    const { r } = await tree()
    const before = savedNow()

    await now().deleteDiagrams([r.id])

    expect(savedNow()).toEqual(before)
    expect(useUi.getState().toasts.map((toast) => toast.message)).toContain('Delete the system instead — its overview is never removed on its own.')
  })

  it('takes a block\u2019s named views with it, leaving no hang behind on a block that is gone', async () => {
    const system = systemRecord('s1', 'Payments', 'r')
    const r = stored('r', 'Payments overview', [{ ...node('api', 'service'), opens: 'c1', views: [{ label: 'Deployment', diagram: 'v1' }] }, node('db', 'database')], { systemId: 's1' })
    const c1 = stored('c1', 'Payment API, inside', [node('auth', 'service')], { systemId: 's1', parent: { diagramId: 'r', blockId: 'api' } })
    const v1 = stored('v1', 'Payment API, deployed', [node('node1', 'service')], { systemId: 's1', parent: { diagramId: 'r', blockId: 'api' } })
    saveSaved(savedWith([r, c1, v1], { systems: { s1: system }, open: 'r' }), storage)
    useDiagrams.setState(createDiagramsState(), true)
    now().adopt({ id: 'r', name: 'Payments overview', viewport: null, listing: summariesOf(savedNow()) })
    await useDiagram.getState().open(savedNow().diagrams.find((diagram) => diagram.id === 'r')!.model)

    await now().removeBlocksCascade(['api'], [])

    const kept = savedNow()
    expect(kept.diagrams.map((diagram) => diagram.id)).toEqual(['r'])
    // Nothing hangs from the block that is gone: the tree stands.
    expect(treeProblems(kept)).toEqual([])

    await stepBackAny()
    expect([...savedNow().diagrams.map((diagram) => diagram.id)].sort()).toEqual(['c1', 'r', 'v1'])
  })

  it('takes the blocks and their insides as one step, with no step of the drawing itself', async () => {
    const { c1, c3 } = await tree()
    const pastBefore = useDiagram.getState().history.past.length

    await now().removeBlocksCascade(['api'], [])

    // The block and its edges are gone from the drawing, and no content step was made.
    expect(useDiagram.getState().model.nodes.map((node) => node.id)).toEqual(['db', 'link'])
    expect(useDiagram.getState().history.past.length).toBe(pastBefore)
    // The insides went with the blocks, in the same step.
    expect(savedNow().diagrams.map((diagram) => diagram.id)).toEqual(['r', 'c2'])
    void c1
    void c3

    await stepBackAny()
    expect(useDiagram.getState().model.nodes.map((node) => node.id)).toEqual(['api', 'db', 'link'])
    expect([...savedNow().diagrams.map((diagram) => diagram.id)].sort()).toEqual(['c1', 'c2', 'c3', 'r'])
  })
})

describe('a system copied, and a root kept', () => {
  /** A system with a root and a child; the visitor back on the root. */
  const payments = async () => {
    await now().create('Payments')
    const rootId = now().id
    useDiagram.getState().addBlock('service', { x: 0, y: 0 })
    await now().zoomIn('svc1')
    const childId = now().id
    await now().back()
    return { rootId, childId }
  }

  it('copies the whole system under new ids, and one step back takes the copy away', async () => {
    const { rootId, childId } = await payments()

    await now().duplicateSystem()

    const kept = savedNow()
    const copy = Object.values(kept.systems).find((system) => system.name === 'Payments (2)')
    expect(copy).toBeDefined()
    const copyDiagrams = kept.diagrams.filter((diagram) => diagram.systemId === copy!.id)
    expect(copyDiagrams).toHaveLength(2)
    const copyRoot = copyDiagrams.find((diagram) => diagram.parent === null)!
    expect(copyRoot.name).toBe('Payments (2) overview')
    const ids = new Set(copyDiagrams.map((diagram) => diagram.id))
    expect(ids.has(rootId)).toBe(false)
    expect(ids.has(childId)).toBe(false)
    expect(copyDiagrams.find((diagram) => diagram.parent !== null)?.parent?.diagramId).toBe(copyRoot.id)
    // The original stands as it was, and the copy is what is open.
    expect(kept.diagrams.some((diagram) => diagram.id === rootId)).toBe(true)
    expect(now().id).toBe(copyRoot.id)

    await stepBackAny()
    const after = savedNow()
    expect(Object.values(after.systems).some((system) => system.id === copy!.id)).toBe(false)
    expect(after.diagrams.some((diagram) => ids.has(diagram.id))).toBe(false)
  })

  it('changes nothing for a diagram that hangs from a block', async () => {
    const { childId } = await payments()
    await now().open(childId)
    const before = savedNow()

    await now().duplicateSystem()

    expect(savedNow()).toEqual(before)
    expect(now().id).toBe(childId)
  })

  it('never removes a root on its own: the system is the way', async () => {
    const { rootId } = await payments()
    const before = savedNow()

    await now().remove(rootId)

    expect(savedNow()).toEqual(before)
    expect(useUi.getState().toasts.map((toast) => toast.message)).toContain('Delete the system instead — its overview is never removed on its own.')
  })
})

describe('a new system', () => {
  it('names its top after the system, with room in the name for what it is', async () => {
    await now().create('Payments')

    expect(Object.values(savedNow().systems)[0]?.name).toBe('Payments')
    expect(now().name).toBe('Payments overview')
  })

  it('starts with core alone, or with the packs of the open diagram when asked', async () => {
    const packs = [...useDiagram.getState().model.packs, { id: 'gcp', version: '1.0.0' }]
    await now().importModel({ ...useDiagram.getState().model, packs }, 'With a pack')
    const withPack = now().id

    await now().create()
    expect(useDiagram.getState().model.packs.map((pack) => pack.id)).toEqual(['core'])

    await now().open(withPack)
    await now().create(undefined, true)
    expect(now().id).not.toBe(withPack)
    expect(useDiagram.getState().model.packs).toEqual(packs)
    expect(savedNow().diagrams.find((diagram) => diagram.id === now().id)?.model.packs).toEqual(packs)
  })
})

describe('a stand-in that follows the block it stands for', () => {
  /* A collector fed by a CRM, feeding a store. */
  const withDetail = async () => {
    await now().importModel(
      model(
        [
          { ...node('crm', 'externalSystem'), name: 'CRM' },
          { ...node('svc1', 'service'), name: 'Orders API' },
          { ...node('db1', 'database'), name: 'Orders store' },
        ],
        [edge('crm', 'svc1', {}, 'e1'), edge('svc1', 'db1', {}, 'e2')],
      ),
      'Lake',
    )
    const parent = now().id
    await now().move(['svc1'], 'Inside')
    return { parent, child: now().id }
  }

  it('names the original when a diagram is begun from a block or blocks are moved out', async () => {
    const { parent, child } = await withDetail()
    const standIns = useDiagram.getState().model.nodes.filter((block) => block.standIn !== undefined && block.standIn !== false)

    expect(standIns.map((block) => block.standIn)).toEqual([
      { diagram: parent, block: 'crm' },
      { diagram: parent, block: 'db1' },
    ])
    // The stand-in is not the block it stands for, and it opens the diagram where that one is drawn.
    expect(standIns.map((block) => block.id)).not.toEqual(['crm', 'db1'])
    expect(standIns.every((block) => block.opens === parent)).toBe(true)
    expect(child).toBe(now().id)
  })

  it('takes the new name of the original when the child is opened again', async () => {
    const { parent, child } = await withDetail()
    await now().back()
    useDiagram.getState().updateBlock('crm', { name: 'Partners CRM' })

    await now().open(child)

    const standIn = useDiagram.getState().model.nodes.find((block) => block.name === 'Partners CRM')
    expect(standIn?.standIn).toEqual({ diagram: parent, block: 'crm' })
    expect(now().missingOriginals).toEqual([])
  })

  it('keeps the last name of a stand-in whose original is gone, and marks it', async () => {
    const { parent, child } = await withDetail()
    await now().back()
    const saved = savedNow()
    const original = saved.diagrams.find((diagram) => diagram.id === parent)!
    const detail = saved.diagrams.find((diagram) => diagram.id === child)!
    expect(detail.model.nodes.some((block) => block.name === 'CRM')).toBe(true)
    // The original is no longer where the stand-in says it is.
    saveSaved(
      {
        ...saved,
        diagrams: [
          original,
          {
            ...detail,
            model: {
              ...detail.model,
              nodes: detail.model.nodes.map((block) => (block.name === 'CRM' ? { ...block, standIn: { diagram: parent, block: 'gone' } as const } : block)),
            },
          },
        ],
      },
      storage,
    )

    await now().open(child)

    const kept = useDiagram.getState().model.nodes.find((block) => block.name === 'CRM')
    expect(kept).toBeDefined()
    expect(now().missingOriginals).toEqual([kept!.id])
  })
})

describe('moving blocks to a diagram of their own', () => {
  const lake = async () => {
    await now().importModel(
      model(
        [node('crm', 'externalSystem'), node('svc1', 'service'), node('db1', 'database'), node('api', 'service')],
        [edge('crm', 'svc1', {}, 'e1'), edge('svc1', 'db1', {}, 'e2'), edge('db1', 'api', {}, 'e3'), edge('api', 'svc1', {}, 'e4')],
      ),
      'Lake',
    )
    return now().id
  }

  it.each(['move', 'zoomIn'])('keeps an edit made while %s loads the diagram tools', async action => {
    const from = await lake()
    const pending = action === 'move' ? now().move(['svc1'], 'Inside') : now().zoomIn('svc1')
    useDiagram.getState().updateBlock('svc1', { name: 'Updated' })
    await pending
    expect(now().id).toBe(from)
    expect(useDiagram.getState().model.nodes.find(node => node.id === 'svc1')?.name).toBe('Updated')
    expect(savedNow().diagrams.some(diagram => diagram.parent?.diagramId === from)).toBe(false)
  })

  it('leaves a group that opens the new diagram where the blocks were, joined as they were, and opens the new diagram', async () => {
    const from = await lake()

    await now().move(['svc1', 'db1'], 'Ingestion')

    expect(now().name).toBe('Ingestion')
    expect(now().trail).toEqual([{ diagram: from, name: 'Lake', block: expect.any(String) }])
    // The blocks, then a stand-in for the CRM and one for the API, each joined as it was.
    const { nodes, edges } = useDiagram.getState().model
    expect(nodes.slice(0, 2).map((block) => block.id)).toEqual(['svc1', 'db1'])
    expect(nodes.slice(2).map((block) => block.name)).toEqual(['crm', 'api'])
    expect(edges).toHaveLength(4)

    const left = savedNow().diagrams.find((diagram) => diagram.id === from)?.model
    const group = left?.nodes.find((block) => block.name === 'Ingestion')
    expect(group?.opens).toBe(now().id)
    expect(left?.nodes.map((block) => block.id)).toEqual(['crm', group?.id, 'api'])
    // The API is called by the collector and calls it back: both connections now reach the group, each its own way.
    expect(left?.edges.map((link) => `${link.from}->${link.to}`)).toEqual([`crm->${group?.id}`, `${group?.id}->api`, `api->${group?.id}`])
    expect(now().trail[0]?.block).toBe(group?.id)
  })

  it('names the group left behind and the new diagram after the first block when no name is given', async () => {
    await lake()

    await now().move(['svc1', 'db1'], '   ')

    expect(now().name).toBe('svc1')
    const left = savedNow().diagrams.find((diagram) => diagram.id !== now().id)?.model
    expect(left?.nodes.find((block) => block.opens === now().id)?.name).toBe('svc1')
  })

  it('changes nothing when none of the blocks named is in the diagram', async () => {
    await lake()

    await now().move(['nope'], 'Nothing')

    expect(now().name).toBe('Lake')
    expect(now().listing).toHaveLength(1)
  })
})

describe('a file that holds several diagrams', () => {
  it('opens as diagrams that keep opening one another, under the names they were saved with', async () => {
    const text = JSON.stringify({
      diagrams: [
        { id: 'f1', name: 'Lake', model: model([{ ...node('svc1', 'service'), opens: 'f2' }]) },
        { id: 'f2', name: 'Detail', model: model([{ ...node('db1', 'database'), opens: 'f1' }]) },
      ],
    })
    const file = { name: 'lake.json', text: async () => text } as unknown as File

    expect(await now().importFile(file)).toBe(true)

    expect(now().listing.map((diagram) => diagram.name)).toEqual(['Lake', 'Detail'])
    const [imported] = now().listing
    expect(now().id).toBe(imported?.id)
    // No id from the file is used again: the link between them is the tree of one system.
    const importedDiagram = savedNow().diagrams.find((diagram) => diagram.id === imported?.id)!
    const inside = savedNow().diagrams.find((diagram) => diagram.name === 'Detail')!
    expect(inside.parent).toEqual({ diagramId: importedDiagram.id, blockId: 'svc1' })
    expect(inside.systemId).toBe(importedDiagram.systemId)
    // The old field comes along, re-pointed to the ids this browser gave, so recorded steps still read it.
    expect(useDiagram.getState().model.nodes[0]?.opens).toBe(inside.id)

    expect(await now().openFrom('svc1')).toBe(true)
    expect(now().name).toBe('Detail')
  })

  it('opens none of them when one does not hold together', async () => {
    await now().importModel(model([node('svc1', 'service')]), 'Orders')
    const text = JSON.stringify({ diagrams: [{ id: 'f1', name: 'Lake', model: model([node('svc1', 'service')]) }, { id: 'f2', name: 'Broken', model: { version: 1, nodes: [] } }] })
    const file = { name: 'lake.json', text: async () => text } as unknown as File

    expect(await now().importFile(file)).toBe(false)

    expect(now().name).toBe('Orders')
    expect(now().listing).toHaveLength(1)
  })
})

describe('the steps kept with the tab', () => {
  it('come back with a diagram that is opened again in the same tab, and not with a new one', async () => {
    now().adopt({ id: 'd1', name: 'Orders', viewport: null, listing: [{ id: 'd1', name: 'Orders', savedAt: 1 }] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    await now().create()
    expect(useDiagram.getState().history.past).toEqual([])

    // What was kept for the first one, as the saving does before the tab goes away.
    keepUndo('d1', { past: [model()], future: [] }, model([node('svc1', 'service')]))
    await now().open('d1')

    expect(useDiagram.getState().history.past).toHaveLength(1)
  })
})

describe('a name the browser had no room for', () => {
  let id = ''
  let stored = true
  const disk = { full: true }
  const saveOpenDiagram = () => saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)

  // "Orders", which is not open, is renamed while the storage refuses every write.
  beforeEach(async () => {
    disk.full = true
    await now().importModel(model([node('svc1', 'service')]), 'Orders')
    await now().importModel(model([]), 'Lake')
    useUi.setState({ toasts: [], saved: 'idle' })
    useDiagramStorage({
      getItem: (key) => storage.getItem(key),
      setItem: (key, value) => {
        if (disk.full) throw new Error('The storage is full.')
        storage.setItem(key, value)
      },
      removeItem: (key) => storage.removeItem(key),
    })
    id = now().listing.find((summary) => summary.name === 'Orders')!.id
    stored = now().rename('Checkout', id)
    useDiagrams.setState({ flush: saveOpenDiagram })
  })
  afterEach(() => useDiagrams.setState({ flush: () => undefined, refusedRename: null }))
  const storedName = (id: string) => savedNow().diagrams.find((diagram) => diagram.id === id)?.name
  const listedName = (id: string) => now().listing.find((summary) => summary.id === id)?.name
  const messages = () => useUi.getState().toasts.map((toast) => toast.message)

  it('is not shown in the list', () => {
    expect(stored).toBe(false)
    expect([listedName(id), storedName(id)]).toEqual(['Orders', 'Orders'])
    expect(messages()).toEqual([NOT_KEPT])
  })

  it('keeps its message after a good save of the open diagram, until the name is stored', () => {
    disk.full = false
    saveOpenDiagram()
    expect(messages()).toEqual([NOT_KEPT])

    expect(now().rename('Checkout', id)).toBe(true)

    expect([listedName(id), storedName(id)]).toEqual(['Checkout', 'Checkout'])
    expect(messages()).toEqual([])
  })

  it('does not replace a name another tab gave the diagram since', () => {
    const kept = savedNow()
    saveSaved({ ...kept, diagrams: kept.diagrams.map((diagram) => (diagram.id === id ? { ...diagram, name: 'From the other tab' } : diagram)) }, storage)
    disk.full = false

    expect(now().rename('Checkout', id)).toBe(true)

    expect([listedName(id), storedName(id)]).toEqual(['From the other tab', 'From the other tab'])
    expect(messages()).toEqual([])
  })

  it('leaves the name of the open diagram on the page, and stores it with the next save', () => {
    expect(now().rename('Lake two')).toBe(true)
    expect([now().name, storedName(now().id)]).toEqual(['Lake two', 'Lake'])
    disk.full = false
    saveOpenDiagram()

    expect(storedName(now().id)).toBe('Lake two')
  })
})

describe('the messages of a diagram', () => {
  const messages = () => useUi.getState().toasts.map((toast) => toast.message)

  beforeEach(async () => {
    useUi.setState({ toasts: [] })
    await now().create('First')
    await now().create('Second')
  })

  it('go when another diagram is opened', async () => {
    useUi.getState().toast('error', 'Something in "Second" went wrong.')
    const first = now().listing.find((diagram) => diagram.name === 'First overview')
    if (!first) throw new Error('The first diagram was not kept.')

    await now().open(first.id)

    expect(now().name).toBe('First overview')
    expect(messages()).toEqual([])
  })

  it('go when a new diagram is started', async () => {
    useUi.getState().toast('error', 'Something in "Second" went wrong.')

    await now().create('Third')

    expect(messages()).toEqual([])
  })

  it('stay when what was said is about the browser and not about a diagram, and are one message and not two', async () => {
    // From now on the browser keeps nothing, for the save after a change as much as for the diagrams.
    const full: StorageLike = { ...storage, setItem: () => { throw new Error('The storage is full.') } }
    useDiagramStorage(full)
    useDiagrams.setState({ flush: () => saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, full) })

    now().rename('Renamed')

    expect(messages()).toEqual([NOT_KEPT])
    // The diagrams said it after the save did, in the same words: one message, with the action still on it.
    expect(useUi.getState().toasts.map((toast) => toast.action?.label)).toEqual(['Download it'])
    useDiagramStorage(storage)

    await now().create('Third')

    expect(messages()).toEqual([NOT_KEPT])
    useDiagrams.setState({ flush: () => undefined })
  })

  it('still say which blocks no longer open a diagram after the one opened in its place is on screen', async () => {
    const ids = Object.fromEntries(now().listing.map((diagram) => [diagram.name, diagram.id])) as Record<string, string>
    // In "First", a block opens "Second", which hangs from it. "Second" is open, and it is the one removed.
    await now().open(ids['First overview']!)
    useDiagram.getState().addBlock('service', { x: 0, y: 0 })
    now().setChildBlock(ids['Second overview']!, ids['First overview']!, 'svc1')
    // The mark on the block, the way a zoom leaves it: the parent beside the old field.
    useDiagram.getState().updateBlock('svc1', { opens: ids['Second overview'] })
    await now().open(ids['Second overview']!)
    useUi.getState().toast('error', 'Something in "Second" went wrong.')

    await now().remove()

    expect(now().name).toBe('First overview')
    expect(useDiagram.getState().model.nodes.find((node) => node.id === 'svc1')?.opens).toBeUndefined()
    // The message is about the diagram now on screen, so it is said once that diagram is there, and not before.
    expect(messages()).toEqual(['"Second overview" was removed. 1 block that opened it no longer do.'])
  })

  it('take the review\'s open lists with them', async () => {
    useUi.getState().setReviewOpen(['core:core-db-no-replica:warn:why:'])
    const first = now().listing.find((diagram) => diagram.name === 'First overview')
    if (!first) throw new Error('The first diagram was not kept.')

    await now().open(first.id)

    expect(useUi.getState().reviewOpen).toEqual([])
  })

  it('about a file that was opened stay after it is opened', async () => {
    const kept = model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1')])
    const file = new File([JSON.stringify(kept)], 'orders.json', { type: 'application/json' })
    useUi.getState().toast('error', 'Something in "Second" went wrong.')

    await now().importFile(file)

    expect(messages()).toEqual(['Opened "orders.json": 2 blocks, 1 connection.'])
  })
})

describe('the tab that is open after another diagram goes on screen', () => {
  const openTab = () => useUi.getState().tab
  const firstId = () => {
    const first = now().listing.find((diagram) => diagram.name === 'First overview')
    if (!first) throw new Error('The first diagram was not kept.')
    return first.id
  }

  beforeEach(async () => {
    useUi.setState({ toasts: [], stepId: null, recording: false, reviewMarks: true })
    await now().create('First')
    await now().create('Second')
    useUi.getState().setTab('flows')
  })

  it('is the review after a new diagram is started', async () => {
    await now().create('Third')

    expect(openTab()).toBe('review')
  })

  it('is the review after another diagram is opened', async () => {
    await now().open(firstId())

    expect(openTab()).toBe('review')
  })

  it('is the review after a file is opened', async () => {
    const file = new File([JSON.stringify(model([node('svc1', 'service')]))], 'orders.json', { type: 'application/json' })

    await now().importFile(file)

    expect(openTab()).toBe('review')
  })

  it('is the review after a block opens another diagram, and the properties of that block on the way back', async () => {
    useDiagram.getState().addBlock('service', { x: 0, y: 0 })
    // First becomes the inside of Second's new block, the way a zoom from it would leave it.
    const second = now().id
    const first = firstId()
    now().updateStoredModel(second, useDiagram.getState().model)
    const kept = savedNow()
    const secondSystem = kept.diagrams.find((diagram) => diagram.id === second)?.systemId ?? ''
    saveSaved(
      {
        ...kept,
        systems: Object.fromEntries(Object.entries(kept.systems).filter(([, system]) => system.rootDiagramId !== first)),
        diagrams: kept.diagrams.map((diagram) =>
          diagram.id === first ? { ...diagram, systemId: secondSystem, parent: { diagramId: second, blockId: 'svc1' } } : diagram,
        ),
      },
      storage,
    )

    await now().openFrom('svc1')
    expect([now().name, openTab()]).toEqual(['First overview', 'review'])

    await now().back()
    // Going back lands on the block, and a block that is landed on is one chosen: its properties open.
    expect([now().name, openTab(), useUi.getState().selected.nodes]).toEqual(['Second overview', 'properties', ['svc1']])
  })

  it('is the review with no step of a scenario chosen, whatever was chosen in the diagram before', async () => {
    useUi.getState().setStep('s2')

    await now().open(firstId())

    expect([openTab(), useUi.getState().stepId]).toEqual(['review', null])
  })

  it('ends a comparison marked on the diagram before', async () => {
    useUi.getState().setComparisonShown({ otherId: firstId(), otherName: 'First overview', marksFor: compareWith({ model: model([node('svc1', 'service')]), packs: [] }) })

    await now().open(firstId())

    expect(useUi.getState().comparisonShown).toBeNull()
  })

  it('is the review with the recording off, when one was on in the diagram before', async () => {
    useUi.getState().setRecording(true)

    await now().open(firstId())

    expect([openTab(), useUi.getState().recording]).toEqual(['review', false])
  })

  it('is the properties when a block is chosen, wherever the tab was', () => {
    useUi.getState().setTab('review')

    useUi.getState().select({ nodes: ['svc1'] })

    expect(openTab()).toBe('properties')
  })

  it('keeps cross-diagram marks across autosave and undo, while pruning stale marks on bundle export', async () => {
    const childModel = model([node('svc', 'service'), node('db', 'database')], [edge('svc', 'db')])
    const parentModel = {
      ...model([{ ...node('gw', 'service'), opens: 'child' }]),
      flows: [
        {
          id: 'f1',
          name: 'Across',
          steps: [{ id: 's1', type: 'message' as const, caption: 'In child', diagram: 'child', nodes: ['svc', 'db'], edge: 'svc->db' }],
        },
      ],
    }
    const parent = stored('parent', 'Parent', [], { savedAt: 1, systemId: 'sys', model: parentModel })
    const child = stored('child', 'Child', [], { savedAt: 2, systemId: 'sys', model: childModel, parent: { diagramId: 'parent', blockId: 'gw' } })
    saveSaved(savedWith([parent, child], { systems: { sys: systemRecord('sys', 'Parent', 'parent') }, open: 'child' }), storage)
    await now().open('child')

    useDiagram.getState().removeElements(['db'], [])
    saveOpen({ model: useDiagram.getState().model, viewport: DEFAULT_VIEWPORT, prefs: {} }, storage)
    // Deleting and autosaving in child does not strip parent's marks so undo restores everything.
    expect(savedNow().diagrams.find((diagram) => diagram.id === 'parent')?.model.flows?.[0]?.steps[0]).toEqual({
      id: 's1',
      type: 'message',
      caption: 'In child',
      diagram: 'child',
      nodes: ['svc', 'db'],
      edge: 'svc->db',
    })

    useDiagram.getState().undo()
    expect(useDiagram.getState().model.nodes.some((block) => block.id === 'db')).toBe(true)

    // Exporting a bundle omits deleted child targets from the exported parent without overwriting saved state.
    useDiagram.getState().removeElements(['db'], [])
    await now().open('parent')
    const exported = JSON.parse(now().toTeamJson()) as { diagrams: StoredDiagram[] }
    expect(exported.diagrams[0]?.model.flows?.[0]?.steps[0]).toEqual({
      id: 's1',
      type: 'message',
      caption: 'In child',
      diagram: 'child',
      nodes: ['svc'],
    })
  })
})

describe('a copy opened from a team link', () => {
  const LINK = 'abcdefghijklmnop'

  beforeEach(() => {
    useUi.setState({ toasts: [] })
    shareServiceIs('https://share.example')
    firebaseAuthIs(auth())
  })

  /** Answers the team share asked for, with the version named, and nothing else. */
  const servingVersion = (version?: number) =>
    shareFetchIs((async (url: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'GET' && String(url).endsWith(`/s/${LINK}?view=portfolio`)) {
        const said = { diagram: model([node('svc1', 'service')]), expiresAt: '2099-01-01T00:00:00.000Z', title: 'Orders', ...(version === undefined ? {} : { version }) }
        return new Response(JSON.stringify(said), { status: 200, headers: { 'Content-Type': 'application/json' } })
      }
      return new Response(JSON.stringify({ error: 'none' }), { status: 404 })
    }) as unknown as typeof fetch)

  it('remembers the link it came from, and how far it had come', async () => {
    servingVersion(7)

    await useDiagrams.getState().openShared({ id: LINK, key: null }, () => {})

    expect(originOf(now().id, storage)).toEqual({ share: LINK, version: 7 })
  })

  it('counts a share that says no version of its own as the first', async () => {
    servingVersion(undefined)

    await useDiagrams.getState().openShared({ id: LINK, key: null }, () => {})

    expect(originOf(now().id, storage)).toEqual({ share: LINK, version: 1 })
  })

  it('opens a version beside the rest, named for it, and remembers how far it had come', async () => {
    await now().importModel(model([node('svc1', 'service')]), 'Orders')

    const opened = await now().openTeamVersion(LINK, 3, JSON.stringify(model([node('db1', 'database')])))

    expect(opened).toBe(true)
    expect(now().name).toBe('Orders (version 3)')
    expect(now().listing).toHaveLength(2)
    expect(originOf(now().id, storage)).toEqual({ share: LINK, version: 3 })
  })

  // The newer version bar reads the link as soon as the open diagram changes, and does not ask again.
  it('has the link of a version recorded by the time the copy is the open diagram', async () => {
    await now().importModel(model([node('svc1', 'service')]), 'Orders')
    const seen: (Origin | null)[] = []
    const stop = useDiagrams.subscribe((state, before) => {
      if (state.id !== before.id) seen.push(originOf(state.id, storage))
    })

    await now().openTeamVersion(LINK, 3, JSON.stringify(model([node('db1', 'database')])))
    stop()

    expect(seen).toEqual([{ share: LINK, version: 3 }])
  })

  it('names a version opened from a copy of another version with its own number only', async () => {
    await now().importModel(model([node('svc1', 'service')]), 'Orders')
    const version = JSON.stringify(model([node('db1', 'database')]))
    const opened: string[] = []
    for (const n of [1, 2, 1, 3]) {
      expect(await now().openTeamVersion(LINK, n, version)).toBe(true)
      opened.push(now().name)
    }
    expect(opened).toEqual(['Orders (version 1)', 'Orders (version 2)', 'Orders (version 1) (2)', 'Orders (version 3)'])
    expect(now().listing.map((one) => one.name)).toEqual(expect.arrayContaining(['Orders', ...opened]))
  })

  it('keeps a version number that the published diagram has in its own name', async () => {
    const version = JSON.stringify({ version: 2, diagrams: [{ id: 'd', name: 'Plan (version 1)', model: model([node('db1', 'database')]) }] })
    expect(await now().openTeamVersion(LINK, 2, version)).toBe(true)
    expect(now().name).toBe('Plan (version 1) (version 2)')
  })

  it('opens a version with more than twenty block types with all of them, since its reader has no file to correct', async () => {
    const blocks = Array.from({ length: 22 }, (_, at) => ({ type: `own${at + 1}`, label: `Own ${at + 1}`, extends: 'database', category: 'Data', colour: '#4F6BED' }))

    expect(await now().openTeamVersion('abcdefghijklmnop', 3, JSON.stringify({ ...model([node('svc1', 'own22')]), blocks }))).toBe(true)

    expect(useDiagram.getState().model.blocks).toEqual(blocks)
    expect(useUi.getState().toasts.map((toast) => toast.message).join()).toContain('22 custom block types')
  })

  it('opens none and changes nothing when the version is not a diagram this app can read', async () => {
    await now().importModel(model([node('svc1', 'service')]), 'Orders')

    const opened = await now().openTeamVersion(LINK, 3, 'not a diagram')

    expect(opened).toBe(false)
    expect(now().name).toBe('Orders')
    expect(now().listing).toHaveLength(1)
    expect(originOf(now().id, storage)).toBeNull()
  })
})

describe('systems of diagrams', () => {
  /** One system whose top is a diagram with the blocks named. */
  const seed = (id: string, name: string, blocks: string[]): void => {
    saveSaved(
      savedWith([stored(id, name, blocks.map((block) => node(block, 'service')), { systemId: id })], {
        systems: { [id]: systemRecord(id, name, id) },
        lastOpenedSystemId: id,
      }),
      storage,
    )
  }

  it('makes a new system, with a root diagram named after it, when a diagram is created', async () => {
    seed('s1', 'Orders system', ['svc1'])

    await now().create()

    const kept = savedNow()
    expect(treeProblems(kept)).toEqual([])
    expect(Object.keys(kept.systems)).toHaveLength(2)
    const fresh = Object.values(kept.systems).find((system) => system.id !== 's1')!
    expect(fresh.name).toBe('Untitled system')
    const root = kept.diagrams.find((diagram) => diagram.id === fresh.rootDiagramId)!
    expect(root.name).toBe('Untitled system overview')
    expect(root.parent).toBeNull()
    expect(now().id).toBe(root.id)
  })

  it('hangs the diagram a zoom makes under the block zoomed into, in the same system, with the old field beside the parent', async () => {
    seed('s1', 'Orders system', ['svc1'])
    await now().adopt({ id: 's1', name: 'Orders system', viewport: null, listing: summariesOf(savedNow()) })
    await useDiagram.getState().open(savedNow().diagrams[0]!.model)

    await now().zoomIn('svc1')

    const kept = savedNow()
    expect(treeProblems(kept)).toEqual([])
    const child = kept.diagrams.find((diagram) => diagram.id !== 's1')!
    expect(child.systemId).toBe('s1')
    expect(child.parent).toEqual({ diagramId: 's1', blockId: 'svc1' })
    expect(child.name).toBe('svc1, inside')
    // The old field is written beside the parent, so recorded scenario steps still find their way in.
    expect(kept.diagrams.find((diagram) => diagram.id === 's1')?.model.nodes[0]?.opens).toBe(child.id)
    expect(now().id).toBe(child.id)
    // The way back remembers the block that was zoomed into.
    expect(now().trail).toEqual([{ diagram: 's1', name: 'Orders system', block: 'svc1' }])
  })

  it('opens the diagram a block is the inside of when it is asked for by the block', async () => {
    seed('s1', 'Orders system', ['svc1'])
    await now().adopt({ id: 's1', name: 'Orders system', viewport: null, listing: summariesOf(savedNow()) })
    await useDiagram.getState().open(savedNow().diagrams[0]!.model)
    await now().zoomIn('svc1')
    // Back up first, so opening goes down again rather than being there already.
    await now().back()

    expect(await now().openFrom('svc1')).toBe(true)
    expect(childOfBlock('s1', 'svc1', savedNow().diagrams)?.id).toBe(now().id)
  })

  it('hangs a diagram made by moving blocks under the group left in their place', async () => {
    seed('s1', 'Orders system', ['svc1', 'svc2'])
    await now().adopt({ id: 's1', name: 'Orders system', viewport: null, listing: summariesOf(savedNow()) })
    await useDiagram.getState().open(savedNow().diagrams[0]!.model)

    await now().move(['svc1'], 'The moved one')

    const kept = savedNow()
    expect(treeProblems(kept)).toEqual([])
    const moved = kept.diagrams.find((diagram) => diagram.id !== 's1')!
    expect(moved.parent?.diagramId).toBe('s1')
    const group = kept.diagrams[0]!.model.nodes.find((one) => one.id === moved.parent?.blockId)!
    expect(group.type).toBe('group')
    expect(now().id).toBe(moved.id)
  })

  it('takes the diagrams beneath with one that is removed', async () => {
    seed('s1', 'Orders system', ['svc1'])
    await now().adopt({ id: 's1', name: 'Orders system', viewport: null, listing: summariesOf(savedNow()) })
    await useDiagram.getState().open(savedNow().diagrams[0]!.model)
    await now().zoomIn('svc1')
    const childId = now().id
    // Hang a diagram under the child, from a block the child is kept with (what a zoom from inside it would make).
    const kept = savedNow()
    const innerBlock = kept.diagrams.find((diagram) => diagram.id === childId)!.model.nodes[0]!.id
    const grandchild = stored('grand', 'The child, inside', [node('g1', 'service')], {
      systemId: 's1',
      parent: { diagramId: childId, blockId: innerBlock },
    })
    saveSaved({ ...kept, diagrams: [...kept.diagrams, grandchild] }, storage)
    await useDiagram.getState().open(model([node('inner1', 'service')]))

    await now().remove(childId)

    const after = savedNow()
    expect(treeProblems(after)).toEqual([])
    expect(after.diagrams.map((diagram) => diagram.id)).toEqual(['s1'])
    expect(descendantIds('s1', after.diagrams)).toEqual([])
    expect(now().id).toBe('s1')
  })

  it('keeps the root of a one-diagram system when it is asked to go: the system is the way', async () => {
    seed('s1', 'Orders system', ['svc1'])
    await now().adopt({ id: 's1', name: 'Orders system', viewport: null, listing: summariesOf(savedNow()) })
    await useDiagram.getState().open(savedNow().diagrams[0]!.model)
    const before = savedNow()

    await now().remove()

    expect(savedNow()).toEqual(before)
    expect(useUi.getState().toasts.map((toast) => toast.message)).toContain('Delete the system instead — its overview is never removed on its own.')
  })

  it('keeps diagram names alone within a system when one is renamed', async () => {
    seed('s1', 'Orders system', ['svc1'])
    await now().adopt({ id: 's1', name: 'Orders system', viewport: null, listing: summariesOf(savedNow()) })
    await useDiagram.getState().open(savedNow().diagrams[0]!.model)
    await now().zoomIn('svc1')

    await now().rename('Orders System', now().id)

    expect(savedNow().diagrams.find((diagram) => diagram.id === now().id)?.name).toBe('Orders System (2)')
    expect(treeProblems(savedNow())).toEqual([])
  })

  it('gives a model opened from a file a system of its own', async () => {
    seed('s1', 'Orders system', ['svc1'])

    await now().importModel(model([node('x1', 'service')]), 'Imported')

    const kept = savedNow()
    expect(treeProblems(kept)).toEqual([])
    const imported = kept.diagrams.find((diagram) => diagram.name === 'Imported')!
    expect(imported.parent).toBeNull()
    expect(kept.systems[imported.systemId]).toBeTruthy()
    expect(kept.systems[imported.systemId]?.rootDiagramId).toBe(imported.id)
  })

  it('builds the tree of a bundle out of the opens links between its diagrams', async () => {
    seed('s1', 'Orders system', ['svc1'])

    await now().openBundle([
      { id: 't', name: 'Bundle top', model: model([{ ...node('x', 'service'), opens: 'i' }]) },
      { id: 'i', name: 'Bundle inside', model: model([node('y', 'service')]) },
    ])

    const kept = savedNow()
    expect(treeProblems(kept)).toEqual([])
    const top = kept.diagrams.find((diagram) => diagram.name === 'Bundle top')!
    const inside = kept.diagrams.find((diagram) => diagram.name === 'Bundle inside')!
    expect(inside.parent).toEqual({ diagramId: top.id, blockId: 'x' })
    expect(inside.systemId).toBe(top.systemId)
    expect(kept.systems[top.systemId]?.rootDiagramId).toBe(top.id)
    // The old field comes along re-pointed, so recorded scenario steps still read it.
    expect(top.model.nodes[0]?.opens).toBe(inside.id)
  })

  it('keeps a diagram\'s place in its tree when what is on screen is written over what is kept', async () => {
    seed('s1', 'Orders system', ['svc1'])
    await now().adopt({ id: 's1', name: 'Orders system', viewport: null, listing: summariesOf(savedNow()) })
    await useDiagram.getState().open(savedNow().diagrams[0]!.model)
    await now().zoomIn('svc1')
    const childId = now().id
    const drawn = model([node('inner1', 'service'), node('inner2', 'service')])

    now().updateStoredModel(childId, drawn)

    const kept = savedNow()
    const child = kept.diagrams.find((diagram) => diagram.id === childId)!
    expect(child.systemId).toBe('s1')
    expect(child.parent).toEqual({ diagramId: 's1', blockId: 'svc1' })
  })

  it('keeps a child attached when its block is cut and pasted back into place', async () => {
    seed('s1', 'Orders system', ['zap1'])
    await now().adopt({ id: 's1', name: 'Orders system', viewport: null, listing: summariesOf(savedNow()) })
    await useDiagram.getState().open(savedNow().diagrams[0]!.model)
    await now().zoomIn('zap1')
    await now().back()
    const clip = useDiagram.getState().copy(['zap1'])

    await useDiagram.getState().removeElements(['zap1'], [])
    await useDiagram.getState().paste(clip, undefined, true)

    // The pasted block keeps its id on screen, so the tree still stands with the diagram inside it: read the live model.
    const live = diagramsWithLive('s1', useDiagram.getState().model, savedNow().diagrams)
    expect(treeProblems({ ...savedNow(), diagrams: live })).toEqual([])
  })

  it('moves a diagram that stands alone under a block when it is set as its inside', async () => {
    seed('s1', 'Orders system', ['svc1'])
    await now().adopt({ id: 's1', name: 'Orders system', viewport: null, listing: summariesOf(savedNow()) })
    await now().importModel(model([node('x1', 'service')]), 'Lone')
    const lone = savedNow().diagrams.find((diagram) => diagram.name === 'Lone')!

    await now().setChildBlock(lone.id, 's1', 'svc1')

    const kept = savedNow()
    const moved = kept.diagrams.find((diagram) => diagram.id === lone.id)!
    expect(moved.parent).toEqual({ diagramId: 's1', blockId: 'svc1' })
    expect(moved.systemId).toBe('s1')
    expect(kept.systems[lone.systemId]).toBeUndefined()
    expect(treeProblems(kept)).toEqual([])
  })

  it('keeps what is saved when the autosave would leave a tree that does not stand', async () => {
    seed('s1', 'Orders system', ['svc1'])
    await now().adopt({ id: 's1', name: 'Orders system', viewport: null, listing: summariesOf(savedNow()) })
    await useDiagram.getState().open(savedNow().diagrams[0]!.model)
    await now().zoomIn('svc1')
    await now().back()
    const before = savedNow()
    // The block someone zoomed into is deleted on screen, as the Delete key does.
    await useDiagram.getState().removeElements(['svc1'], [])

    saveOpen({ model: useDiagram.getState().model, viewport: null, prefs: {} }, storage)

    // The save that does not stand is not written: what was kept stays exactly as it was.
    expect(savedNow()).toEqual(before)
    expect(treeProblems(savedNow())).toEqual([])
  })



  it('keeps the tree of a file whose system is named after its top diagram, under the ids this browser gives', async () => {
    const sys = systemRecord('d1', 'Orders system', 'd1')
    const text = JSON.stringify({
      version: 2,
      systems: [sys],
      diagrams: [
        { id: 'd1', name: 'Orders', systemId: 'd1', parent: null, model: model([{ ...node('svc1', 'service'), opens: 'd2' }]) },
        { id: 'd2', name: 'Orders inside', systemId: 'd1', parent: { diagramId: 'd1', blockId: 'svc1' }, model: model([node('db1', 'database')]) },
      ],
    })
    const file = { name: 'orders.json', text: async () => text } as unknown as File

    expect(await now().importFile(file)).toBe(true)

    const kept = savedNow()
    expect(treeProblems(kept)).toEqual([])
    const root = kept.diagrams.find((diagram) => diagram.name === 'Orders')!
    const inside = kept.diagrams.find((diagram) => diagram.name === 'Orders inside')!
    expect(inside.systemId).toBe(root.systemId)
    expect(inside.parent?.diagramId).toBe(root.id)
    expect(kept.systems[root.systemId]?.rootDiagramId).toBe(root.id)
  })

  it('makes the names of a tree moved under a block stand alone in the system it joins', async () => {
    seed('s1', 'Orders system', ['svc1', 'svc2'])
    await now().adopt({ id: 's1', name: 'Orders system', viewport: null, listing: summariesOf(savedNow()) })
    // The system's root is renamed to match a diagram that stands alone, so the move collides by name.
    await now().rename('Lone B', 's1')
    await now().importModel(model([node('x1', 'service')]), 'Lone A')
    const first = savedNow().diagrams.find((diagram) => diagram.name === 'Lone A')!
    await now().importModel(model([node('x2', 'service')]), 'Lone B')
    const second = savedNow().diagrams.find((diagram) => diagram.name === 'Lone B' && diagram.id !== 's1')!

    await now().setChildBlock(first.id, 's1', 'svc1')
    await now().setChildBlock(second.id, 's1', 'svc2')

    const kept = savedNow()
    expect(treeProblems(kept)).toEqual([])
    const moved = kept.diagrams.filter((diagram) => diagram.parent?.diagramId === 's1')
    expect(moved).toHaveLength(2)
    expect(new Set(moved.map((diagram) => diagram.name.toLowerCase())).size).toBe(moved.length)
    expect(moved.map((diagram) => diagram.name).sort()).toEqual(['Lone A', 'Lone B (2)'])
    expect(moved.every((diagram) => diagram.systemId === 's1')).toBe(true)
  })

  it('says so, out loud, when a change is refused for leaving a tree that does not stand', async () => {
    seed('s1', 'Orders system', ['svc1'])
    await now().adopt({ id: 's1', name: 'Orders system', viewport: null, listing: summariesOf(savedNow()) })
    await now().importModel(model([node('x1', 'service')]), 'Lone')
    const lone = savedNow().diagrams.find((diagram) => diagram.name === 'Lone')!
    const told = vi.spyOn(console, 'error').mockImplementation(() => undefined)

    // A move under a block the parent diagram does not have is refused before anything is written,
    // with a word about the block (the phase 5B change: the keeper's guard is the second net).
    now().setChildBlock(lone.id, 's1', 'nope')

    told.mockRestore()
    expect(useUi.getState().toasts.some((toast) => toast.message.includes('nothing was moved'))).toBe(true)
    expect(savedNow().diagrams.find((diagram) => diagram.id === lone.id)?.parent).toBeNull()
  })

  it('refuses to keep a tree that does not stand, and says so', () => {
    const told = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const system = systemRecord('s1', 'Orders system', 'top')
    const top = stored('top', 'Orders system', [node('api', 'service')], { systemId: 's1' })
    const both = (id: string): ReturnType<typeof stored> => stored(id, id, [node('db', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
    const broken = savedWith([top, both('c1'), both('c2')], { systems: { s1: system } })

    expect(guardTree(broken)).toBeNull()
    expect(told).toHaveBeenCalled()
    expect(guardTree(savedWith([top], { systems: { s1: system } }))).not.toBeNull()
    told.mockRestore()
  })
})

describe('the actions the map asks of the store', () => {
  // Whatever a test before left chosen on the canvas, each of these starts with nothing chosen.
  beforeEach(() => {
    useUi.setState({ selected: { nodes: [], edges: [] } })
  })

  /* Two systems: Alpha with one diagram, Beta with a root and the child that was on show last. */
  const twoSystems = async () => {
    const aTop = stored('a-top', 'Alpha', [node('a1', 'service')], { systemId: 's1' })
    const bTop = stored('b-top', 'Beta', [node('b1', 'service')], { systemId: 's2' })
    const bChild = stored('b-child', 'Beta, inside', [node('b2', 'service')], { systemId: 's2', parent: { diagramId: 'b-top', blockId: 'b1' } })
    saveSaved(
      savedWith([aTop, bTop, bChild], {
        systems: { s1: systemRecord('s1', 'Alpha', 'a-top', { updatedAt: '2026-01-01T00:00:00.000Z' }), s2: systemRecord('s2', 'Beta', 'b-top', { lastOpenedDiagramId: 'b-child' }) },
        open: 'a-top',
        lastOpenedSystemId: 's1',
      }),
      storage,
    )
    now().adopt({ id: 'a-top', name: 'Alpha', viewport: null, listing: summariesOf(savedNow()) })
    await useDiagram.getState().open(savedNow().diagrams.find((diagram) => diagram.id === 'a-top')!.model)
  }

  /* One system whose top holds an API block, with the diagram that is its inside. */
  const withInside = async () => {
    const top = stored('top', 'Payments', [node('api', 'service')], { systemId: 'sys' })
    const inside = stored('api-in', 'API, inside', [node('db', 'database')], { systemId: 'sys', parent: { diagramId: 'top', blockId: 'api' } })
    saveSaved(savedWith([top, inside], { systems: { sys: systemRecord('sys', 'Payments', 'top') }, open: 'api-in', lastOpenedSystemId: 'sys' }), storage)
    now().adopt({ id: 'api-in', name: 'API, inside', viewport: null, listing: summariesOf(savedNow()) })
    await useDiagram.getState().open(savedNow().diagrams.find((diagram) => diagram.id === 'api-in')!.model)
  }

  it('opens a stored diagram without the policies that do not read, and says so', async () => {
    await withInside()
    const { model } = savedNow().diagrams.find((diagram) => diagram.id === 'top')!
    const policies = [{}] as unknown as NonNullable<typeof model.policies>
    saveSaved({ ...savedNow(), diagrams: savedNow().diagrams.map((diagram) => (diagram.id === 'top' ? { ...diagram, model: { ...model, policies } } : diagram)) }, storage)

    await now().open('top')

    expect(now().id).toBe('top')
    expect(useDiagram.getState().model.policies).toBeUndefined()
    expect(useUi.getState().toasts.map((toast) => toast.message)).toContain('Some policies of this diagram do not read, so they are left out.')
  })

  it('opens a system where its visitor was', async () => {
    await twoSystems()

    await now().openSystem('s2')

    expect(now().id).toBe('b-child')
    expect(now().name).toBe('Beta, inside')
    expect(savedNow().lastOpenedSystemId).toBe('s2')
  })

  it('opens a system at its top when the diagram last on show has moved to another system', async () => {
    await twoSystems()

    // The child is taken into Alpha, under its first block, as a zoom there would do.
    await now().setChildBlock('b-child', 'a-top', 'a1')
    expect(savedNow().diagrams.find((diagram) => diagram.id === 'b-child')?.systemId).toBe('s1')

    await now().openSystem('s2')

    expect(now().id).toBe('b-top')
  })

  it('opens a system at its top when the diagram last on show is gone', async () => {
    await twoSystems()

    await now().remove('b-child')

    await now().openSystem('s2')

    expect(now().id).toBe('b-top')
  })

  it('changes nothing for a system this browser does not keep', async () => {
    await twoSystems()
    const before = savedNow()

    await now().openSystem('nope')

    expect(now().id).toBe('a-top')
    expect(savedNow()).toEqual(before)
  })

  it('names a system what was asked, trimmed, and leaves the root diagram alone', async () => {
    await twoSystems()

    now().renameSystem('s1', '  Billing ')

    expect(savedNow().systems['s1']?.name).toBe('Billing')
    expect(savedNow().systems['s1']?.updatedAt).not.toBe('2026-01-01T00:00:00.000Z')
    expect(savedNow().diagrams.find((diagram) => diagram.id === 'a-top')?.name).toBe('Alpha')
    expect(treeProblems(savedNow())).toEqual([])
  })

  it('names an untitled system after its root diagram, once', async () => {
    await twoSystems()
    now().renameSystem('s1', '')

    now().rename('Payments overview')
    expect(savedNow().systems['s1']?.name).toBe('Payments')
    expect(now().name).toBe('Payments overview')

    now().rename('Checkout')
    expect(savedNow().systems['s1']?.name).toBe('Payments')
    expect(now().name).toBe('Checkout')
    expect(treeProblems(savedNow())).toEqual([])
  })

  it('does not give an untitled system the name another system has', async () => {
    await twoSystems()
    now().renameSystem('s1', '')

    now().rename('beta')

    expect(savedNow().systems['s1']?.name).toBe('beta (2)')
    expect(savedNow().systems['s2']?.name).toBe('Beta')
  })

  it('names a system with no name of its own "Untitled system"', async () => {
    await twoSystems()

    now().renameSystem('s1', '')

    expect(savedNow().systems['s1']?.name).toBe('Untitled system')
  })

  it('does not take a name another system has, whatever the case', async () => {
    await twoSystems()

    now().renameSystem('s1', 'beta')

    expect(savedNow().systems['s1']?.name).toBe('beta (2)')
    expect(savedNow().systems['s2']?.name).toBe('Beta')
  })

  it('shows the diagram a row hangs from, with the block it hangs from picked', async () => {
    await withInside()

    await now().showBlockInParent('api-in')

    expect(now().id).toBe('top')
    expect(useUi.getState().selected.nodes).toEqual(['api'])
  })

  it('changes nothing for a row at the top of its system', async () => {
    await withInside()

    await now().showBlockInParent('top')

    expect(now().id).toBe('api-in')
    expect(useUi.getState().selected).toEqual({ nodes: [], edges: [] })
    expect(savedNow().open).toBe('api-in')
  })

  it('tells which system the map is on, following the diagram on show', async () => {
    await twoSystems()

    expect(currentSystemId()).toBe('s1')

    await now().openSystem('s2')

    expect(currentSystemId()).toBe('s2')
  })

  it('stays with the system last visited when the diagram on show belongs to none', async () => {
    // A diagram kept from between the changes, with no system of its own, beside a system that was visited.
    const stray = stored('stray', 'Loose ends', [node('x1', 'service')], { systemId: '' })
    const old = stored('old', 'Old', [node('y1', 'service')], { systemId: 's1' })
    saveSaved(savedWith([stray, old], { systems: { s1: systemRecord('s1', 'Old', 'old') }, open: 'stray', lastOpenedSystemId: 's1' }), storage)
    now().adopt({ id: 'stray', name: 'Loose ends', viewport: null, listing: summariesOf(savedNow()) })

    expect(currentSystemId()).toBe('s1')
  })
})

describe('the kept-diagrams view', () => {
  /** The cached view and a fresh read of the storage agree on every diagram, the open one's content aside. */
  const agree = () => {
    const view = keptSaved(useDiagrams.getState().listing).diagrams
    const disk = loadSaved(storage).saved?.diagrams ?? []
    expect(view.map((diagram) => diagram.id)).toEqual(disk.map((diagram) => diagram.id))
    for (const diagram of view) {
      const kept = disk.find((one) => one.id === diagram.id)
      expect(diagram.name).toBe(kept?.name)
      expect(diagram.systemId).toBe(kept?.systemId)
      if (diagram.id !== useDiagrams.getState().id) {
        expect(JSON.stringify(diagram.model)).toBe(JSON.stringify(kept?.model))
      }
    }
  }

  it('agrees with the storage after every change that writes it', async () => {
    await now().importModel(model([node('svc1', 'service'), node('db1', 'database')], [edge('svc1', 'db1', {}, 'e1')]), 'Orders')
    agree()
    await now().importModel(model([node('pay1', 'payments')]), 'Payments')
    agree()
    await now().create('Orders proposed')
    agree()
    now().rename('Orders, v2')
    agree()
    const openSystemId = useDiagrams.getState().id
    now().renameSystem(currentSystemId() ?? '', 'The orders system')
    agree()
    await now().duplicateSystem()
    agree()
    now().rename('A copy of the proposal')
    agree()

    // A child under a block of the diagram on show: everything beneath it moves with it.
    const host = useDiagrams.getState().listing.find((diagram) => diagram.name === 'Orders')?.id ?? ''
    await now().open(host)
    agree()
    await now().setChildBlock(useDiagrams.getState().listing.find((diagram) => diagram.name === 'Payments')?.id ?? '', host, 'svc1')
    agree()

    // The open diagram's stored model is written afresh; the view may hold it until the next listing change,
    // since every view that reads it lays the live model over it.
    now().updateStoredModel(openSystemId, model([node('db1', 'database')]))
    agree()
    await now().back()
    agree()
    await now().open(host)
    agree()
    await now().remove(useDiagrams.getState().listing.find((diagram) => diagram.name === 'Orders proposed')?.id)
    agree()
  })

  it('reads what is kept again when the listing it was read for changes, or the storage stand-in swaps', () => {
    const saved = savedWith([stored('lake', 'Lake', [], { savedAt: 1 })])
    saveSaved(saved, storage)
    expect(keptSaved([]).diagrams).toHaveLength(1)
    expect(keptSaved([])).toBe(keptSaved([]))

    const grown = savedWith([stored('lake', 'Lake', [], { savedAt: 1 }), stored('ridge', 'Ridge', [], { savedAt: 2 })])
    saveSaved(grown, storage)
    expect(keptSaved(summariesOf(grown)).diagrams).toHaveLength(2)

    // A stand-in swapped in is read too: tests start from an empty page.
    useDiagramStorage(fakeStorage())
    expect(keptSaved([]).diagrams).toHaveLength(0)
  })

  it('follows the systems as well', () => {
    const saved = savedWith([stored('sys', 'Lake', [], { savedAt: 1, systemId: 'sys' })], { systems: { sys: systemRecord('sys', 'Lake system', 'sys') } })
    saveSaved(saved, storage)
    expect(Object.keys(keptSaved([]).systems)).toEqual(['sys'])
  })
})

describe('a diagram kept in the browser', () => {
  it('reads an old evidence question key in its stable form when it is opened again', async () => {
    const legacy = `core:core-unconfirmed-evidence:warn:instances was inferred by outline import with confidence 0.6, and nobody has confirmed it. A value no person decided cannot settle an invariant.:Check the value against its source and confirm it, or enter it yourself.`
    const stable = `core:core-unconfirmed-evidence:warn:instances was inferred, and nobody has confirmed it. A value no person decided cannot settle an invariant.:Check the value against its source and confirm it, or enter it yourself.`
    const answered = {
      ...model([{ ...node('svc', 'service', { instances: 1 }), evidence: { instances: { origin: 'inferred' as const, tool: 'outline import' } } }]),
      comments: [{ id: 'c1', target: legacy, author: 'Ada', at: '2026-12-18T00:00:00Z', text: 'Checked.' }],
    }
    // Kept as a browser keeps them, opened on another diagram: the one with the answer is reached by a move, not a restore.
    saveSaved(savedWith([stored('d1', 'Answered', [], { savedAt: 1, model: answered }), stored('d2', 'Other', [], { savedAt: 2 })], { open: 'd2' }), storage)

    await now().open('d1')

    expect(useDiagram.getState().model.comments?.[0]?.target).toBe(stable)
    expect(useDiagram.getState().findings.some((finding) => finding.ruleId === 'core-unconfirmed-evidence')).toBe(false)
  })
})
