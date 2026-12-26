import { beforeEach, describe, expect, it, vi } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import { createRegistry } from '../packs/registry.ts'
import type { PackManifest } from '../packs/types.ts'
import { model, node, stored, systemRecord } from '../testing/fixtures.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { keepUndo, useUndoStorage } from '../state/undoKeeper.ts'
import { useUi } from '../state/ui.ts'
import { saveOpen } from '../state/saving.ts'
import { storedDiagram, upsertDiagram } from './diagrams.ts'
import { DEFAULT_VIEWPORT, PREVIOUS_KEY, STORAGE_KEY, UNREADABLE_KEY, parseSaved, saveSaved, serializeSaved } from './storage.ts'
import type { Prefs, Saved, StorageLike, StoredDiagram } from './storage.ts'
import { landAt } from './landAt.ts'
import { firstVisit, followPageLinks, followSharedLink, restore, welcome } from './startup.ts'
import { putTipsAway, tipsPutAway, tipsStillOpen } from './tips.ts'
import { refusePageStorage } from '../testing/pageStorage.ts'

/** A stand-in for the browser's local storage. */
function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  }
}

const prefs: Prefs = { theme: 'dark', paletteOpen: false }

/** A saved session with one diagram: a block with a property set, and the view where it was left. */
const orders = (): StoredDiagram => ({
  id: 'd1',
  name: 'Orders',
  model: { ...model([node('svc1', 'service', { instances: 3 })]), layout: { svc1: { x: 10, y: 20, w: 200, h: 64 } } },
  viewport: { x: -30, y: 12, zoom: 1.25 },
  savedAt: 1,
  systemId: '',
  parent: null,
})
const valid = (): Saved => ({ version: 3, open: 'd1', prefs, diagrams: [orders()], systems: {} })

/** Starting with nothing: a new, empty, untitled diagram. */
const freshStart = (prefs: Prefs = {}) => ({
  id: expect.any(String),
  name: 'Untitled system overview',
  viewport: null,
  listing: [{ id: expect.any(String), name: 'Untitled system overview', savedAt: expect.any(Number) }],
  prefs,
})

/** The stand-in for the browser's storage, shared by the test, the start-up and the diagrams. */
let storage: StorageLike = fakeStorage()
/** The same for the tab's storage, where the steps back are kept. */
let tab: StorageLike = fakeStorage()

beforeEach(() => {
  // A stand-in put on the store by an earlier test must not carry over.
  vi.restoreAllMocks()
  useDiagram.setState({ model: emptyModel(), findings: [], history: { past: [], future: [] }, putOnScreen: false })
  useUi.setState({ toasts: [] })
  useDiagrams.setState(createDiagramsState(), true)
  useDiagramStorage(storage)
  useUndoStorage(tab)
})

describe('restore', () => {
  it('starts with an empty canvas and the default view when nothing was saved', async () => {

    expect(await restore(storage)).toEqual(freshStart())
    expect(useDiagram.getState().model.nodes).toEqual([])
    expect(useUi.getState().toasts).toEqual([])
  })

  it('starts fresh when the browser gives a page no storage, as one set to block what sites keep does', async () => {
    const giveBack = refusePageStorage()
    try {
      expect(await restore()).toEqual(freshStart())
      expect(useDiagram.getState().model.nodes).toEqual([])
      expect(useUi.getState().toasts).toEqual([])
    } finally {
      giveBack()
    }
  })

  it('brings back the way back to the open diagram, as the tree says now, whatever visits an older save remembered', async () => {
    // The way is the tree's: the detail hangs from the svc1 block of Orders. The visits an older save
    // kept under `trail` — a diagram gone, an old name — are not read any more.
    const detail: StoredDiagram = {
      id: 'd2',
      name: 'Inside the service',
      model: model([node('db1', 'database')]),
      viewport: DEFAULT_VIEWPORT,
      savedAt: 2,
      systemId: 'd1',
      parent: { diagramId: 'd1', blockId: 'svc1' },
    }
    storage.setItem(
      STORAGE_KEY,
      serializeSaved({
        ...valid(),
        open: 'd2',
        diagrams: [{ ...orders(), systemId: 'd1' }, detail],
        systems: { d1: { id: 'd1', name: 'Orders', rootDiagramId: 'd1', createdAt: '2026-12-15T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z' } },
        trail: [
          { diagram: 'gone', name: 'Gone', block: null },
          { diagram: 'd1', name: 'Orders, an old name', block: 'svc1' },
        ],
      }),
    )

    const start = await restore(storage)

    expect(start.trail).toEqual([{ diagram: 'd1', name: 'Orders', block: 'svc1' }])
    // Nothing above the open diagram: none to start with.
    storage.setItem(STORAGE_KEY, serializeSaved(valid()))
    expect((await restore(storage)).trail).toBeUndefined()
  })

  it('puts back the open diagram, with its view and preferences', async () => {
    storage.setItem(STORAGE_KEY, serializeSaved(valid()))

    expect(await restore(storage)).toEqual({
      id: 'd1',
      name: 'Orders',
      viewport: { x: -30, y: 12, zoom: 1.25 },
      listing: [{ id: 'd1', name: 'Orders', savedAt: 1 }],
      prefs,
    })

    const model = useDiagram.getState().model
    expect(model.nodes.map((n) => [n.id, n.name, n.props])).toEqual([['svc1', 'svc1', { instances: 3 }]])
    expect(model.layout.svc1).toEqual({ x: 10, y: 20, w: 200, h: 64 })
    expect(useDiagram.getState().history.past).toEqual([])
  })

  it('opens what an earlier release kept under its own name, and keeps it under this release\u2019s from then on', async () => {
    // A storage of its own: the shared one already holds what earlier tests put there.
    const earlier = fakeStorage()
    const text = serializeSaved(valid())
    earlier.setItem('architecture-review-companion', text)

    const start = await restore(earlier)

    expect(start.name).toBe('Orders')
    expect(useDiagram.getState().model.nodes.map((n) => n.id)).toEqual(['svc1'])
    expect(earlier.getItem('architecture-review-companion')).toBeNull()
    expect(earlier.getItem(STORAGE_KEY)).toBe(text)
  })

  it('lists the other diagrams too, and lets the canvas fit one whose view was never moved', async () => {
    const lake = storedDiagram(model([node('db1', 'database')]), DEFAULT_VIEWPORT, { id: 'd2', name: 'Lake' }, 2)
    storage.setItem(STORAGE_KEY, serializeSaved(upsertDiagram(valid(), lake)))

    const result = await restore(storage)

    expect(result.viewport).toBeNull()
    expect(result.listing).toEqual([
      { id: 'd1', name: 'Orders', savedAt: 1 },
      { id: 'd2', name: 'Lake', savedAt: 2 },
    ])
  })

  it('opens a save from before diagrams were kept several at a time as one untitled diagram', async () => {
    storage.setItem(STORAGE_KEY, JSON.stringify({ model: orders().model, viewport: orders().viewport, prefs }))

    const result = await restore(storage)

    expect(result.name).toBe('Untitled diagram')
    expect(result.viewport).toEqual({ x: -30, y: 12, zoom: 1.25 })
    expect(result.prefs).toEqual(prefs)
    expect(useDiagram.getState().model.nodes.map((n) => n.id)).toEqual(['svc1'])
  })

  it('puts back a diagram with the packs it lists, and says when one of them is not installed', async () => {
    const privacy: PackManifest = { id: 'privacy', name: 'Privacy', version: '1.0.0', description: '' }
    const registry = createRegistry([{ folder: 'privacy', load: () => Promise.resolve(privacy) }])
    useDiagram.setState(createInitialState(registry), true)
    storage.setItem(STORAGE_KEY, serializeSaved({ ...valid(), diagrams: [{ ...orders(), model: model([node('svc1', 'service')], [], [], [{ id: 'privacy', version: '1.0.0' }, { id: 'away' }]) }] }))

    await restore(storage, registry)

    expect(useDiagram.getState().packs.map((pack) => pack.id)).toEqual(['core', 'privacy'])
    expect(useUi.getState().toasts.map((toast) => toast.message)).toEqual([
      'The pack "away" is not installed in this copy of the app. Its blocks are shown as generic blocks and its questions are not asked.',
    ])
  })

  it('opens a diagram saved before core was listed, and lists it from then on', async () => {
    const beforeCoreWasListed = JSON.parse(JSON.stringify(orders().model)) as StoredDiagram['model']
    delete (beforeCoreWasListed as Partial<StoredDiagram['model']>).packs
    storage.setItem(STORAGE_KEY, serializeSaved({ ...valid(), diagrams: [{ ...orders(), model: beforeCoreWasListed }] }))

    await restore(storage)

    expect(useDiagram.getState().model.packs).toEqual([{ id: 'core', version: '1.0.0' }])
    expect(useUi.getState().toasts).toEqual([])
  })

  it('keeps the only saved diagram intact when putting it back fails unexpectedly', async () => {
    const privacy: PackManifest = { id: 'privacy', name: 'Privacy', version: '1.0.0', description: '' }
    const registry = createRegistry([{ folder: 'privacy', load: () => Promise.resolve(privacy) }])
    useDiagram.setState(createInitialState(registry), true)
    const text = serializeSaved({ ...valid(), diagrams: [{ ...orders(), model: model([node('svc1', 'service')], [], [], [{ id: 'privacy' }]) }] })
    storage.setItem(STORAGE_KEY, text)
    vi.spyOn(useDiagram.getState(), 'open').mockRejectedValue(new Error('out of memory'))

    await expect(restore(storage, registry)).rejects.toThrow('out of memory')

    expect(storage.getItem(STORAGE_KEY)).toBe(text)
    expect(storage.getItem(UNREADABLE_KEY)).toBeNull()
    expect(useUi.getState().toasts).toEqual([])
  })

  it('sets aside only the diagram that goes wrong in a way nobody expected, and opens the next one', async () => {
    const lake = storedDiagram(model([node('db1', 'database')]), { x: 40, y: 40, zoom: 1 }, { id: 'd2', name: 'Lake' }, 2)
    const text = serializeSaved({ ...upsertDiagram(valid(), lake), open: 'd1' })
    storage.setItem(STORAGE_KEY, text)
    vi.spyOn(useDiagram.getState(), 'open').mockRejectedValueOnce(new Error('out of memory'))

    const result = await restore(storage)

    expect(result.name).toBe('Lake')
    expect(storage.getItem(UNREADABLE_KEY)).toBe(text)
    expect(parseSaved(storage.getItem(STORAGE_KEY))?.saved?.diagrams.map((kept) => kept.name)).toEqual(['Lake'])
    expect(useUi.getState().toasts[0]?.message).toBe('The diagram "Orders" could not be opened, so it was set aside.')
    expect(useUi.getState().toasts[0]?.detail).toContain('out of memory')
  })

  it('keeps text it cannot read, says so, and starts fresh', async () => {
    const storage = fakeStorage()
    storage.setItem(PREVIOUS_KEY, serializeSaved(valid()))
    storage.setItem(STORAGE_KEY, '{not json')

    const result = await restore(storage)

    expect(result).toEqual(freshStart())
    expect(storage.getItem(UNREADABLE_KEY)).toBe('{not json')
    // The error of the text, and then the word that what could not be read is kept and can be opened.
    expect(useUi.getState().toasts.map((toast) => toast.tone)).toEqual(['error', 'info'])
    expect(useUi.getState().toasts[0]?.message).toContain('could not be read')
  })

  it('sets aside the only diagram when it no longer holds together, keeping a copy and saying why', async () => {
    const storage = fakeStorage()
    storage.setItem(STORAGE_KEY, JSON.stringify({ model: { version: 1, nodes: [{ id: 'a', type: 'service', name: 5 }], edges: [] } }))

    const result = await restore(storage)

    expect(result).toEqual(freshStart())
    expect(useDiagram.getState().model.nodes).toEqual([])
    expect(storage.getItem(UNREADABLE_KEY)).not.toBeNull()
    // The empty system the page starts on; the drawing that did not hold together is stashed beside it.
    expect(parseSaved(storage.getItem(STORAGE_KEY))?.saved?.diagrams).toHaveLength(1)
    expect(useUi.getState().toasts[0]?.message).toContain('set aside')
    expect(useUi.getState().toasts[0]?.detail).toContain('nodes[0].name')
  })

  it('opens the next diagram when the one marked open no longer holds together', async () => {
    const lake = storedDiagram(model([node('db1', 'database')]), { x: 40, y: 40, zoom: 1 }, { id: 'd2', name: 'Lake' }, 2)
    const broken = { ...orders(), model: model([{ id: 'svc1', type: 'service', name: 7 } as never]) }
    storage.setItem(STORAGE_KEY, serializeSaved({ ...upsertDiagram(valid(), lake), open: 'd1', diagrams: [broken, lake] }))

    const result = await restore(storage)

    expect(result.id).toBe('d2')
    expect(result.name).toBe('Lake')
    expect(useDiagram.getState().model.nodes.map((n) => n.id)).toEqual(['db1'])
    expect(result.listing.map((diagram) => diagram.id)).toEqual(['d2'])
    expect(storage.getItem(UNREADABLE_KEY)).toContain('"Orders"')
  })

  it('offers the save kept one step back when nothing saved holds any blocks, and opens it when asked', async () => {
    const emptied: StoredDiagram = { ...orders(), model: model() }
    storage.setItem(STORAGE_KEY, serializeSaved({ ...valid(), diagrams: [emptied] }))
    storage.setItem(PREVIOUS_KEY, serializeSaved(valid()))

    const result = await restore(storage)

    expect(result.id).toBe('d1')
    const offer = useUi.getState().toasts.find((toast) => toast.action?.label === 'Open it')
    expect(offer?.message).toContain('an earlier save of "Orders" is kept, with 1 block in it')

    offer?.action?.run()
    await vi.waitFor(() => expect(useDiagrams.getState().listing).toHaveLength(2))
    expect(useDiagrams.getState().name).toBe('Orders (recovered)')
    expect(useDiagram.getState().model.nodes.map((n) => n.id)).toEqual(['svc1'])
  })

  it('says nothing about a kept save while what is saved holds blocks', async () => {
    storage.setItem(STORAGE_KEY, serializeSaved(valid()))
    storage.setItem(PREVIOUS_KEY, serializeSaved(valid()))

    await restore(storage)

    expect(useUi.getState().toasts).toEqual([])
  })
})

describe('a saved diagram with more block types than the limit', () => {
  it('opens with every type, stays as it was saved, and says a downloaded copy has to be reduced', async () => {
    storage = fakeStorage()
    useDiagramStorage(storage)
    const count = 23
    const blocks = Array.from({ length: count }, (_, at) => ({ type: `own${at + 1}`, label: `Own ${at + 1}`, extends: 'database', category: 'Data', colour: '#4F6BED' }))
    const kept: Saved = { ...valid(), diagrams: [{ ...orders(), model: { ...model([node('svc1', 'own23')]), blocks } }] }
    saveSaved(kept, storage)

    const start = await restore(storage)
    expect(start.name).toBe('Orders')

    expect(useDiagram.getState().model.blocks).toEqual(blocks)
    expect(parseSaved(storage.getItem(STORAGE_KEY)!).saved?.diagrams[0]?.model.blocks).toHaveLength(23)
    expect(storage.getItem(UNREADABLE_KEY)).toBeNull()
    expect(useUi.getState().toasts).toEqual([expect.objectContaining({ message: expect.stringContaining('23 custom block types'), detail: expect.stringContaining('once 3 are removed') })])

    // An edit is saved with every type, and the next start finds them all again.
    useDiagrams.getState().adopt(start)
    useDiagram.getState().addBlock('own22', { x: 300, y: 0 })
    saveOpen({ model: useDiagram.getState().model, viewport: null, prefs }, storage)
    const saved = parseSaved(storage.getItem(STORAGE_KEY)).saved?.diagrams[0]?.model
    expect(saved?.nodes.map((one) => one.type)).toEqual(['own23', 'own22'])
    expect(saved?.blocks).toEqual(blocks)
    await restore(storage)
    expect(useDiagram.getState().model.blocks).toEqual(blocks)
  })

  it('does not undo to a step an older version trimmed, when it opens at a start or is opened again', async () => {
    storage = fakeStorage()
    useDiagramStorage(storage)
    const blocks = Array.from({ length: 23 }, (_, at) => ({ type: `own${at + 1}`, label: `Own ${at + 1}`, extends: 'database', category: 'Data', colour: '#4F6BED' }))
    const whole = { ...model([node('svc1', 'own23')]), blocks }
    saveSaved({ ...valid(), diagrams: [{ ...orders(), model: whole }] }, storage)
    // An older tab that had fallen behind kept its steps, and did not save over the diagram.
    keepUndo('d1', { past: [{ ...whole, blocks: blocks.slice(0, 20) }], future: [] }, whole)

    const start = await restore(storage)
    useDiagram.getState().undo()
    expect(useDiagram.getState().model.blocks).toEqual(blocks)

    useDiagrams.getState().adopt(start)
    await useDiagrams.getState().create()
    keepUndo('d1', { past: [{ ...whole, blocks: blocks.slice(0, 20) }], future: [] }, whole)
    await useDiagrams.getState().open('d1')
    useDiagram.getState().undo()
    expect(useDiagram.getState().model.blocks).toEqual(blocks)
  })
})

describe('the steps kept with the tab', () => {
  it('come back with the diagram that was open, so a reload takes nothing back', async () => {
    storage.setItem(STORAGE_KEY, serializeSaved(valid()))
    const before = model([node('svc1', 'service', { instances: 2 })])
    keepUndo('d1', { past: [before], future: [model()] }, orders().model)

    await restore(storage)

    expect(useDiagram.getState().history).toEqual({ past: [before], future: [] })
  })

  it('are left out when another tab saved the diagram since, so Undo cannot put the older drawing over it', async () => {
    storage.setItem(STORAGE_KEY, serializeSaved(valid()))
    keepUndo('d1', { past: [model()], future: [] }, model([node('mine', 'service')]))

    await restore(storage)
    useDiagram.getState().undo()

    expect(useDiagram.getState().history.past).toEqual([])
    expect(useDiagram.getState().model.nodes).toEqual(orders().model.nodes)
  })

  it('are not brought to another diagram, and there are none when the tab kept none', async () => {
    storage.setItem(STORAGE_KEY, serializeSaved(valid()))
    keepUndo('d2', { past: [model()], future: [] }, orders().model)
    await restore(storage)
    expect(useDiagram.getState().history.past).toEqual([])

    keepUndo('d1', { past: [], future: [] }, orders().model)
    await restore(storage)
    expect(useDiagram.getState().history.past).toEqual([])
  })
})

describe('a link that was followed to this page', () => {
  it('is opened, and then taken out of the address', async () => {
    const openShared = vi.spyOn(useDiagrams.getState(), 'openShared').mockResolvedValue(undefined)
    const clear = vi.fn()

    expect(await followSharedLink(`#s=abcdefghijklmnop&k=${'k'.repeat(43)}`, clear)).toBe(true)

    expect(openShared).toHaveBeenCalledWith({ id: 'abcdefghijklmnop', key: 'k'.repeat(43) }, clear)
  })

  it('lands the local address a page was reached by, the exact diagram when the pair stands', async () => {
    const { saved, storage: mine } = paymentsKept()
    useDiagramStorage(mine)
    useDiagrams.getState().adopt({ id: saved.open!, name: 'Payments overview', viewport: null, listing: saved.diagrams.map((one, at) => ({ id: one.id, name: one.name, savedAt: at + 1 })) })
    const taken = vi.fn()

    expect(await followPageLinks({ hash: '', search: '?system=s1&diagram=child' }, taken)).toEqual({ talk: false, opened: false })

    expect(useDiagrams.getState().id).toBe('child')
    // The address is left saying exactly where the person is.
    expect(taken).toHaveBeenCalledWith('?system=s1&diagram=child', true)
  })

  it('lands a system alone where its visitor was, and says so when the diagram it named is not kept', async () => {
    const { saved, storage: mine } = paymentsKept()
    useDiagramStorage(mine)
    useDiagrams.getState().adopt({ id: saved.open!, name: 'Payments overview', viewport: null, listing: saved.diagrams.map((one, at) => ({ id: one.id, name: one.name, savedAt: at + 1 })) })
    const taken = vi.fn()

    expect(await followPageLinks({ hash: '', search: '?system=s1' }, taken)).toEqual({ talk: false, opened: false })
    expect(useDiagrams.getState().id).toBe('top')
    // The system alone opens its overview, and the address says so.
    expect(taken).toHaveBeenCalledWith('?system=s1&diagram=top&overview=home', true)

    const asked = await followPageLinks({ hash: '', search: '?system=s1&diagram=gone' }, taken)
    expect(asked).toEqual({ talk: false, opened: false })
    expect(useDiagrams.getState().id).toBe('top')
    expect(useUi.getState().toasts.at(-1)?.message).toContain("isn't in this browser")
    expect(taken).toHaveBeenLastCalledWith('?system=s1&diagram=top', true)
  })

  it('keeps the overview tab in the address an overview link leaves, and strips it when the diagram is gone', async () => {
    const { saved, storage: mine } = paymentsKept()
    useDiagramStorage(mine)
    useDiagrams.getState().adopt({ id: saved.open!, name: 'Payments overview', viewport: null, listing: saved.diagrams.map((one, at) => ({ id: one.id, name: one.name, savedAt: at + 1 })) })
    const taken = vi.fn()

    await followPageLinks({ hash: '', search: '?system=s1&diagram=top&overview=journeys' }, taken)

    expect(taken).toHaveBeenCalledOnce()
    expect(taken).toHaveBeenCalledWith('?system=s1&diagram=top&overview=journeys', true)
    expect(useUi.getState()).toMatchObject({ overview: true, overviewTab: 'journeys' })

    taken.mockClear()
    await followPageLinks({ hash: '', search: '?system=s1&diagram=gone&overview=journeys' }, taken)

    expect(taken).toHaveBeenCalledWith('?system=s1&diagram=top', true)
  })

  it('a link that names its system lands the person in that system here', async () => {
    const { saved, storage: mine } = paymentsKept()
    // Two systems are kept; the link names the one the shared file called file-sys, which landed here as Payments.
    const withMap = { ...saved, prefs: { ...saved.prefs, systemIds: { 'file-sys': 's1' } } }
    saveSaved(withMap, mine)
    useDiagramStorage(mine)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagram.setState(createInitialState(), true)
    useDiagrams.getState().adopt({ id: 'child', name: 'Payment API, inside', viewport: null, listing: saved.diagrams.map((one, at) => ({ id: one.id, name: one.name, savedAt: at + 1 })) })

    await landAt({ diagram: 'child', system: 'file-sys' })

    // Still in the system the link names (here it was already there), and nothing is said.
    expect(useDiagrams.getState().id).toBe('child')
    expect(useUi.getState().toasts).toEqual([])
  })

  it('landing on a nested diagram from a share link replaces history with no extra pushes', async () => {
    const mine = fakeStorage()
    const sys1 = systemRecord('s1', 'Other', 'other-root')
    const sys2 = systemRecord('s2', 'Orders', 'root')
    const otherRoot = stored('other-root', 'Other overview', [node('x', 'service')], { systemId: 's1' })
    const root = stored('root', 'Orders overview', [node('api', 'service')], { systemId: 's2' })
    const nested = stored('nested', 'API, inside', [node('b1', 'service')], { systemId: 's2', parent: { diagramId: 'root', blockId: 'api' } })
    const saved: Saved = {
      version: 3,
      open: 'other-root',
      prefs: { systemIds: { 'file-sys': 's2' }, fileIds: { 'file-nested': 'nested' } },
      diagrams: [otherRoot, root, nested],
      systems: { s1: sys1, s2: sys2 },
      lastOpenedSystemId: 's1',
    }
    saveSaved(saved, mine)
    useDiagramStorage(mine)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagram.setState(createInitialState(), true)
    useDiagrams.getState().adopt({
      id: 'other-root',
      name: 'Other overview',
      viewport: null,
      listing: saved.diagrams.map((one, at) => ({ id: one.id, name: one.name, savedAt: at + 1 })),
    })
    const pushes: string[] = []
    vi.stubGlobal('location', { pathname: '/', search: '', hash: '' })
    vi.stubGlobal('history', {
      state: null,
      back: () => undefined,
      forward: () => undefined,
      go: () => undefined,
      pushState: (_s: unknown, _t: string, url?: string) => pushes.push(url ?? ''),
      replaceState: () => undefined,
    })

    await landAt({ diagram: 'file-nested', system: 'file-sys', block: 'b1' })

    expect(useDiagrams.getState().id).toBe('nested')
    expect(useUi.getState().selected.nodes).toEqual(['b1'])
    expect(pushes).toHaveLength(0)
  })

  it('keeps the existing address when a deep-link landing is refused by storage', async () => {
    const { saved, storage: mine } = paymentsKept()
    saveSaved(saved, mine)
    useDiagramStorage(mine)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagram.setState(createInitialState(), true)
    useDiagrams.getState().adopt({
      id: saved.open!,
      name: 'Payments overview',
      viewport: null,
      listing: saved.diagrams.map((one, at) => ({ id: one.id, name: one.name, savedAt: at + 1 })),
    })
    mine.setItem = () => {
      throw new Error('QuotaExceededError')
    }
    const taken = vi.fn()

    await followPageLinks({ hash: '', search: '?system=s1&diagram=child' }, taken)

    expect(useDiagrams.getState().id).toBe('top')
    expect(taken).not.toHaveBeenCalled()
  })

  it('is nothing to do where the address names no link', async () => {
    const openShared = vi.spyOn(useDiagrams.getState(), 'openShared').mockResolvedValue(undefined)
    const clear = vi.fn()

    expect(await followSharedLink('', clear)).toBe(false)
    expect(await followSharedLink('#old', clear)).toBe(false)
    expect(openShared).not.toHaveBeenCalled()
    expect(clear).not.toHaveBeenCalled()
  })
})

/** Payments with a child, saved in a keeper of its own, so an address has something to name. */
function paymentsKept(): { saved: Saved; storage: StorageLike } {
  const mine = fakeStorage()
  const saved: Saved = {
    version: 3,
    systems: { s1: { id: 's1', name: 'Payments', rootDiagramId: 'top', createdAt: '2026-12-15T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z' } },
    open: 'top',
    prefs: {},
    diagrams: [
      { ...storedDiagram(model([node('api', 'service')]), DEFAULT_VIEWPORT, { id: 'top', name: 'Payments overview', systemId: 's1' }) },
      { ...storedDiagram(model([node('auth', 'service')]), DEFAULT_VIEWPORT, { id: 'child', name: 'Payment API, inside', systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } }) },
    ],
  }
  saveSaved(saved, mine)
  return { saved, storage: mine }
}

describe('the links a page was reached by', () => {
  const taken = vi.fn()

  beforeEach(() => {
    taken.mockReset()
    // What one link opens is kept, and must not lend its name to what the next test opens.
    useDiagramStorage(fakeStorage())
  })

  it('open the example one names before anything is shown, and come out of the address once it has', async () => {
    // As the app does first: the start it restored is taken on, here an empty diagram that was never named.
    useDiagrams.getState().adopt({ id: 'd1', name: 'Untitled diagram', viewport: null, listing: [] })

    expect(await followPageLinks({ hash: '', search: '?example=orders&present=1' }, taken)).toEqual({ talk: true, opened: true })

    expect(useDiagrams.getState().name).toBe('Orders system example')
    expect(useDiagrams.getState().listing.map((diagram) => diagram.name)).not.toContain('Untitled diagram')
    // Only what is left of the search goes back, with the hash as it was.
    expect(taken).toHaveBeenCalledOnce()
    expect(taken).toHaveBeenCalledWith('', true)
  })

  it('start no talk where the link asked for none', async () => {
    expect(await followPageLinks({ hash: '', search: '?example=maps' }, taken)).toEqual({ talk: false, opened: true })
    expect(taken).toHaveBeenCalledWith('', true)
  })

  it('start the talk a link asked for once its opening is confirmed, and take the link out of the address then', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Mine', viewport: null, listing: [] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    useUi.setState({ saved: 'unsaved' })
    // The talk fills the screen where the browser lets it, which a page under test does not.
    vi.stubGlobal('document', { documentElement: {} })

    expect(await followPageLinks({ hash: '', search: '?example=orders&present=1' }, taken)).toEqual({ talk: false, opened: false })

    // Nothing has opened yet, and the address is as the link left it.
    expect(useDiagrams.getState().name).toBe('Mine')
    expect(taken).not.toHaveBeenCalled()
    useUi.getState().toasts.at(-1)?.action?.run()
    await vi.waitFor(() => expect(useDiagrams.getState().name).toBe("Orders system example"))
    expect(useUi.getState().presenting).not.toBeNull()

    expect(useDiagrams.getState().name).toBe('Orders system example')
    // Out of the address only once the person confirmed, so a reload opens no second copy and asks no more.
    expect(taken).toHaveBeenCalledOnce()
    expect(taken).toHaveBeenCalledWith('', true)
    vi.unstubAllGlobals()
  })

  it('leave the address as it is where the example named nothing, and start no talk', async () => {
    expect(await followPageLinks({ hash: '', search: '?example=no-such-example&present=1' }, taken)).toEqual({ talk: false, opened: false })

    expect(taken).not.toHaveBeenCalled()
    expect(useUi.getState().toasts.at(-1)?.message).toBe('There is no example called "no-such-example".')
  })

  it('are nothing to do where the address names neither an example nor a shared diagram', async () => {
    expect(await followPageLinks({ hash: '', search: '?present=1' }, taken)).toEqual({ talk: false, opened: false })
    expect(await followPageLinks({ hash: '#old', search: '' }, taken)).toEqual({ talk: false, opened: false })
    expect(taken).not.toHaveBeenCalled()
  })

  it('follow a link to a shared diagram first, without its key, and start its talk where a diagram was opened', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Mine', viewport: null, listing: [] })
    const openShared = vi.spyOn(useDiagrams.getState(), 'openShared').mockImplementation(async (_link, clear) => {
      useDiagrams.setState({ id: 'd9', name: 'Shared with me' })
      clear([])
    })
    const link = `#s=abcdefghijklmnop&k=${'k'.repeat(43)}`

    expect(await followPageLinks({ hash: link, search: '?present=1&utm_source=mail' }, taken)).toEqual({ talk: true, opened: true })

    // The search is asked for before the address changes: the talk is read from the link as it came.
    expect(openShared).toHaveBeenCalledWith({ id: 'abcdefghijklmnop', key: 'k'.repeat(43) }, expect.any(Function))
    expect(taken).toHaveBeenCalledOnce()
    expect(taken).toHaveBeenCalledWith('?utm_source=mail', false)
  })

  it('restores the requested lens after resolving a shared block to its local diagram', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Mine', viewport: null, listing: [] })
    vi.spyOn(useDiagrams.getState(), 'openShared').mockImplementation(async (_link, clear) => {
      await useDiagrams.getState().openBundle([{ id: 'source', name: 'Shared', model: model([node('api', 'service')]) }])
      clear([])
    })
    const hash = '#s=abcdefghijklmnop&d=source&b=api&lens=changes'
    await followPageLinks({ hash, search: '' }, taken)
    expect(useUi.getState()).toMatchObject({ tab: 'changes', panelOpen: true, selected: { nodes: ['api'] } })
    expect(taken).toHaveBeenCalledWith('', false)
  })

  it('start no talk where the shared diagram did not open', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: 'Mine', viewport: null, listing: [] })
    vi.spyOn(useDiagrams.getState(), 'openShared').mockResolvedValue(undefined)

    expect(await followPageLinks({ hash: `#s=abcdefghijklmnop&k=${'k'.repeat(43)}`, search: '?present=1' }, taken)).toEqual({ talk: false, opened: false })
  })
})

describe('landing on a diagram and block', () => {
  it('lands on the diagram and selects the block a landing names', async () => {
    const bundle = JSON.stringify({
      diagrams: [
        { id: 'file-top', name: 'Top', model: model([{ ...node('api', 'service'), opens: 'file-leaf' }]) },
        { id: 'file-leaf', name: 'Leaf', model: model([node('queue1', 'queue')]) },
      ],
    })
    await useDiagrams.getState().openBundle(JSON.parse(bundle).diagrams)

    await landAt({ diagram: 'file-leaf', block: 'queue1' })

    expect(useDiagrams.getState().name).toContain('Leaf')
    expect(useUi.getState().selected.nodes).toEqual(['queue1'])
    expect(useUi.getState().toasts).toEqual([])
  })

  it('lands on the diagram with nothing selected, and says so, when the block is gone', async () => {
    await useDiagrams.getState().openBundle([{ id: 'file-top', name: 'Top', model: model([node('api', 'service')]) }])

    await landAt({ diagram: 'file-top', block: 'gone' })

    expect(useUi.getState().selected.nodes).toEqual([])
    expect(useUi.getState().toasts.map((toast) => toast.message)).toContain('That block is not in the diagram the link named.')
  })

  it('follows a page link to its landing as before', async () => {
    const bundle = [
      { id: 'file-top', name: 'Top', model: model([{ ...node('api', 'service'), opens: 'file-leaf' }]) },
      { id: 'file-leaf', name: 'Leaf', model: model([node('queue1', 'queue')]) },
    ]
    vi.spyOn(useDiagrams.getState(), 'openShared').mockImplementation(async (_link, clear) => {
      await useDiagrams.getState().openBundle(bundle)
      clear([])
    })
    const taken = vi.fn()

    expect(await followPageLinks({ hash: `#s=abcdefghijklmnop&k=${'k'.repeat(43)}&d=file-leaf&b=queue1`, search: '' }, taken)).toEqual({
      talk: false,
      opened: true,
    })
    expect(useDiagrams.getState().name).toContain('Leaf')
    expect(useUi.getState().selected.nodes).toEqual(['queue1'])
  })
})

describe('a first visit', () => {
  // What a page with nothing saved starts with: a blank system whose one diagram holds no block (restore, above).
  const empty = { id: 'd1', name: 'Untitled system overview', viewport: null, listing: [{ id: 'd1', name: 'Untitled system overview', savedAt: 1 }], prefs }

  beforeEach(() => {
    useUi.setState({ panelOpen: true, tab: 'review', panelsChosen: { palette: false, panel: false } })
  })

  it('is one where nothing saved holds a block: a page with nothing saved starts with a blank system, whose one diagram holds none', async () => {
    const kept = fakeStorage()
    const start = await restore(kept)

    expect(start.listing).toHaveLength(1)
    expect(firstVisit(kept)).toBe(true)
  })

  it('is one too where only empty diagrams are saved, and is over once a block is', () => {
    const kept = fakeStorage()
    kept.setItem(STORAGE_KEY, serializeSaved({ ...valid(), diagrams: [{ ...orders(), model: emptyModel() }] }))
    expect(firstVisit(kept)).toBe(true)

    kept.setItem(STORAGE_KEY, serializeSaved(valid()))
    expect(firstVisit(kept)).toBe(false)
  })

  it('is over once the help was put away, though every diagram has gone since', () => {
    const kept = fakeStorage()
    putTipsAway(kept)

    expect(firstVisit(kept)).toBe(false)
  })

  it('is one where the browser gives a page no storage, and nothing is thrown', () => {
    const giveBack = refusePageStorage()
    try {
      expect(firstVisit()).toBe(true)
      expect(welcome(firstVisit(), false)).toBe(true)
    } finally {
      giveBack()
    }
  })

  // The walkthrough is offered by choice (#243): the first visit is the blank canvas until the person asks for the sample.
  it('offers the walkthrough and opens nothing: the blank canvas, its tab and its panels stay as they are', () => {
    const kept = fakeStorage()
    useDiagramStorage(kept)
    useDiagrams.getState().adopt(empty)
    useUi.setState({ panelOpen: false, tab: 'flows' })

    expect(welcome(firstVisit(kept), false, kept)).toBe(true)

    expect(useDiagrams.getState().id).toBe('d1')
    expect(useDiagrams.getState().name).toBe('Untitled system overview')
    expect(useDiagram.getState().model.nodes).toHaveLength(0)
    expect(useUi.getState().tab).toBe('flows')
    expect(useUi.getState().panelOpen).toBe(false)
    // Said to have been shown, so a reload before it is put away offers it again.
    expect(tipsStillOpen(kept)).toBe(true)
  })

  it('offers nothing over a diagram a link opened, and marks the offer shown, so the next visit of their own is offered', () => {
    const kept = fakeStorage()
    useDiagramStorage(kept)
    useDiagrams.getState().adopt(empty)

    expect(welcome(firstVisit(kept), true, kept)).toBe(false)

    expect(useDiagrams.getState().id).toBe('d1')
    expect(useDiagram.getState().model.nodes).toHaveLength(0)
    expect(useUi.getState().tab).toBe('review')
    // The promise of a first visit is kept for later: what the link opened is what the person came for,
    // so nothing is offered over it now, but the next visit of their own is still offered.
    expect(tipsStillOpen(kept)).toBe(true)

    // The reload through the same link: the offer is not put over it again.
    expect(welcome(firstVisit(kept), true, kept)).toBe(false)

    // The next visit of their own, ordinary: the offer comes, though the linked diagram's blocks are saved.
    expect(welcome(false, false, kept)).toBe(true)
  })

  it('hides an offer still standing where a link opens a diagram, and does not put it away', async () => {
    const kept = fakeStorage()
    useDiagramStorage(kept)
    useDiagrams.getState().adopt(empty)
    expect(welcome(firstVisit(kept), false, kept)).toBe(true)
    // The person drew and saved a block, then reloaded through the link.
    useDiagrams.getState().adopt({ id: 'd2', name: 'Mine', viewport: null, listing: [{ id: 'd2', name: 'Mine', savedAt: 1 }] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))

    expect(welcome(false, true, kept)).toBe(false)

    // Not put away: the next ordinary visit offers again.
    expect(tipsStillOpen(kept)).toBe(true)
    expect(welcome(false, false, kept)).toBe(true)
  })

  it('does not bring the offer back for a linked visitor who put it away', () => {
    const kept = fakeStorage()
    useDiagramStorage(kept)
    useDiagrams.getState().adopt(empty)
    putTipsAway(kept)

    expect(welcome(firstVisit(kept), true, kept)).toBe(false)
    expect(welcome(firstVisit(kept), false, kept)).toBe(false)
    // The put-away is terminal: a linked first visit does not overwrite it with shown.
    expect(tipsPutAway(kept)).toBe(true)
  })

  it('keeps cross-diagram scenario steps intact on reload when the referenced diagram is saved', async () => {
    const kept = fakeStorage()
    const child: StoredDiagram = {
      id: 'child',
      name: 'Child',
      model: model([node('db1', 'database')]),
      viewport: DEFAULT_VIEWPORT,
      savedAt: 1,
      systemId: '',
      parent: null,
    }
    const parentModel: ReturnType<typeof model> = {
      ...model([{ ...node('api', 'service'), opens: 'child' }]),
      flows: [
        {
          id: 'f1',
          name: 'Across',
          steps: [
            { id: 's1', type: 'process', caption: 'Enter child', nodes: ['api'], into: true },
            { id: 's2', type: 'process', caption: 'Query db', diagram: 'child', nodes: ['db1'] },
          ],
        },
      ],
    }
    const parent = storedDiagram(parentModel, DEFAULT_VIEWPORT, { id: 'parent', name: 'Parent' })
    const saved: Saved = { version: 3, open: 'parent', prefs: {}, diagrams: [parent, child], systems: {} }
    kept.setItem(STORAGE_KEY, serializeSaved(saved))

    await restore(kept, createRegistry([]))

    const step = useDiagram.getState().model.flows?.[0]?.steps[1]
    expect(step).toEqual({ id: 's2', type: 'process', caption: 'Query db', diagram: 'child', nodes: ['db1'] })
    expect(useUi.getState().toasts).toEqual([])
  })

  it('keeps the offer on a reload until it is put away, without touching the diagram or panels', async () => {
    const kept = fakeStorage()
    useDiagramStorage(kept)
    useDiagrams.getState().adopt(empty)
    expect(welcome(firstVisit(kept), false, kept)).toBe(true)

    // The person drew their own diagram and reloaded without putting the tips away.
    useDiagrams.getState().adopt({ id: 'd2', name: 'Mine', viewport: null, listing: [{ id: 'd2', name: 'Mine', savedAt: 1 }] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    useUi.setState({ panelOpen: false, tab: 'properties' })

    expect(welcome(firstVisit(kept), false, kept)).toBe(true)
    expect(useDiagram.getState().model.nodes).toHaveLength(1)
    expect(useUi.getState().tab).toBe('properties')
    expect(useUi.getState().panelOpen).toBe(false)

    // Once put away, a reload keeps it away.
    putTipsAway(kept)
    expect(welcome(firstVisit(kept), false, kept)).toBe(false)
  })

  it('gives someone returning from before nothing of it', async () => {
    const kept = fakeStorage()
    useDiagrams.getState().adopt({ id: 'd1', name: 'Mine', viewport: null, listing: [] })
    await useDiagram.getState().open(model([node('svc1', 'service')]))
    useUi.setState({ panelOpen: false, tab: 'properties' })

    expect(await welcome(false, false, kept)).toBe(false)

    expect(useDiagram.getState().model.nodes).toHaveLength(1)
    expect(useUi.getState().tab).toBe('properties')
    expect(useUi.getState().panelOpen).toBe(false)
  })
})
