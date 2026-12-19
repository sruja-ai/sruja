import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Stop } from '../io/storage.ts'
import { saveSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { forgetContentSeqs } from './editClock.ts'
import { forgetSteps } from './structural.ts'
import { useUi } from './ui.ts'

/*
 * Phase 4, the way the store moves: the trail comes from the tree the diagrams make, not from the
 * visits of the person; "up" goes to the parent the tree names; every landing says what the browser's
 * history is to do about it; and a keeper that refuses the save leaves the page and the history alone.
 */

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

const now = () => useDiagrams.getState()

let storage: StorageLike

/** The browser's history, as counts and addresses, so the tests can see what a landing did to it. */
let pushes: { id: string; url: string }[]
let replaces: { id: string; url: string }[]
function watchBrowser(): void {
  pushes = []
  replaces = []
  vi.stubGlobal('location', { pathname: '/', search: '', hash: '' })
  vi.stubGlobal('history', {
    state: null,
    back: () => undefined,
    forward: () => undefined,
    go: () => undefined,
    pushState: (state: unknown, _title: string, url?: string) => pushes.push({ ...(state as { id: string; systemId?: string }), url: url ?? '' }),
    replaceState: (state: unknown, _title: string, url?: string) => replaces.push({ ...(state as { id: string; systemId?: string }), url: url ?? '' }),
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

/** Payments, with a chain three deep and a second branch, the root on screen. */
function seedWay(): void {
  const system = systemRecord('s1', 'Payments', 'top')
  const top = stored('top', 'Payments overview', [node('api', 'service'), node('ledger', 'service')], { systemId: 's1' })
  const api = stored('payment-api', 'Payment API, inside', [node('auth', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
  const auth = stored('authorization', 'Authorization, inside', [node('fraud', 'service')], { systemId: 's1', parent: { diagramId: 'payment-api', blockId: 'auth' } })
  const fraud = stored('fraud', 'Fraud detection, inside', [node('db', 'database')], { systemId: 's1', parent: { diagramId: 'authorization', blockId: 'fraud' } })
  const ledger = stored('ledger', 'Ledger, inside', [node('book', 'database')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'ledger' } })
  const all = [top, api, auth, fraud, ledger]
  saveSaved(savedWith(all, { systems: { s1: system }, open: 'top' }), storage)
  now().adopt({
    id: 'top',
    name: 'Payments overview',
    viewport: null,
    listing: all.map((diagram, at) => ({ id: diagram.id, name: diagram.name, savedAt: at + 1 })),
  })
}

const stopsOfFraud: Stop[] = [
  { diagram: 'top', name: 'Payments overview', block: null },
  { diagram: 'payment-api', name: 'Payment API, inside', block: 'api' },
  { diagram: 'authorization', name: 'Authorization, inside', block: 'auth' },
]

beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  useUi.setState({ toasts: [] })
  storage = fakeStorage()
  useDiagramStorage(storage)
  useDiagrams.setState(createDiagramsState(), true)
  forgetSteps()
  forgetContentSeqs()
  watchBrowser()
  seedWay()
})

it('up opens the parent the tree names, even when the visits do not', async () => {
  // Arrived at the deepest diagram the way the Map does, by opening it straight: no visit put the
  // others on the way, and still the tree says what is above it.
  await now().open('fraud')
  expect(now().id).toBe('fraud')
  await now().up()
  expect(now().id).toBe('authorization')
  expect(now().trail.map((stop) => stop.diagram)).toEqual(['top', 'payment-api'])
})

it('up is nothing at the top of a system', async () => {
  await now().up()
  expect(now().id).toBe('top')
})

it('opening a diagram derives the way from the tree, not from the visits', async () => {
  await now().open('fraud')
  expect(now().trail.map((stop) => stop.diagram)).toEqual(['top', 'payment-api', 'authorization'])
})

it('a browser pop restores without writing, an undo restore stands in place, a visit pushes once', async () => {
  // The browser chose this one: it is on the history already, so nothing is written again.
  await now().historyTo('fraud', stopsOfFraud, null)
  expect(now().id).toBe('fraud')
  expect(pushes).toHaveLength(0)
  // The person chose this one: one entry, exactly.
  await now().open('ledger')
  expect(now().id).toBe('ledger')
  expect(pushes).toHaveLength(1)
  expect(pushes[0]!.id).toBe('ledger')
  // The address names where the person is, so a reload comes back to it.
  // A structural step puts the visitor back where the step found them: the entry stands in place.
  await now().historyTo('payment-api', stopsOfFraud.slice(0, 2), null, { history: 'replace' })
  expect(now().id).toBe('payment-api')
  expect(pushes).toHaveLength(1)
})

it('a landing the keeper refuses leaves the page and the history alone', async () => {
  const keeps = storage.setItem
  storage.setItem = () => {
    throw new Error('full')
  }
  await now().open('fraud')
  expect(now().id).toBe('top')
  expect(pushes).toHaveLength(0)
  storage.setItem = keeps
  // The next ask still lands, and still writes exactly once: nothing of the refusal is left stuck.
  await now().open('fraud')
  expect(now().id).toBe('fraud')
  expect(pushes).toHaveLength(1)
})

it('two asks in one breath land on the newest, written once', async () => {
  const first = now().open('ledger')
  const second = now().open('fraud')
  await Promise.all([first, second])
  expect(now().id).toBe('fraud')
  expect(pushes).toHaveLength(1)
  expect(pushes[0]!.id).toBe('fraud')
})

it('an entry keeps the system it belongs to, and an old entry without one is read as it is', async () => {
  const { entryOf, remember } = await import('./navHistory.ts')
  remember({ id: 'fraud', trail: stopsOfFraud, pick: null, systemId: 's1' })
  expect(entryOf({ id: 'fraud', trail: [], pick: null })).toEqual({ id: 'fraud', trail: [], pick: null })
  expect(entryOf({ id: 'fraud', trail: [], pick: null, systemId: 's1' })).toMatchObject({ id: 'fraud', systemId: 's1' })
})

it('landing names the diagram its system', async () => {
  await now().open('fraud')
  expect(pushes[0]).toMatchObject({ id: 'fraud', systemId: 's1' })
})

it('a child revisited through its marker comes back to the view it was left at', async () => {
  await now().openFrom('api')
  const left = { x: 90, y: 70, zoom: 0.2 }
  now().setViewport(left)
  await now().back()
  // The stored view is what a revisit is promised, and whole is only for one that was never seen.
  await now().openFrom('api')
  expect(now().viewport).toEqual(left)
})

it('a child seen for the first time has no view of its own yet: the canvas fits it', async () => {
  await now().open('ledger')
  now().setViewport({ x: 5, y: 5, zoom: 1 })
  // A first zoom-in makes a child with no view; the landing says so with no view at all.
  const made = await now().zoomIn('book')
  expect(made).toBe(true)
  expect(now().viewport).toBeNull()
})

it('up restores the view the parent was left at and picks the block it hangs from', async () => {
  const left = { x: -30, y: 12, zoom: 1.25 }
  const saved = (await import('../io/storage.ts')).loadSaved(storage).saved!
  ;(await import('../io/storage.ts')).saveSaved(
    { ...saved, diagrams: saved.diagrams.map((one) => (one.id === 'authorization' ? { ...one, viewport: left } : one)) },
    storage,
  )
  await now().open('fraud')
  await now().up()
  expect(now().id).toBe('authorization')
  // The parent comes back at the view it was left at, whole or not.
  expect(now().viewport).toEqual(left)
})

it('up from a child picks the very block it hangs from', async () => {
  await now().open('fraud')
  await now().up()
  expect(useUi.getState().selected.nodes).toEqual(['fraud'])
})

it('an import remembers the systems the file named, so a link can find theirs here', async () => {
  // A bundle that carries a system, opened the way a share opens: every id is minted anew.
  await useDiagrams.getState().importFile(
    new File(
      [
        JSON.stringify({
          version: 2,
          // A system is named by the id of its top diagram, the way this app writes a bundle.
          systems: [{ id: 'file-top', name: 'Orders', rootDiagramId: 'file-top', createdAt: '2026-12-15T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z' }],
          diagrams: [
            { id: 'file-top', name: 'Orders', systemId: 'file-top', parent: null, model: { version: 1, nodes: [{ id: 'api', type: 'service', name: 'Orders API', props: {} }], edges: [], layout: {} } },
          ],
        }),
      ],
      'shared.json',
      { type: 'application/json' },
    ),
  )
  const { loadSaved } = await import('../io/storage.ts')
  const { localSystemOf, localIdOf } = await import('./diagrams.ts')
  const saved = loadSaved(storage).saved!
  const local = saved.diagrams.find((one) => one.id === localIdOf('file-top'))!.systemId
  expect(saved.prefs?.systemIds).toMatchObject({ 'file-top': local })
  expect(localSystemOf('file-top')).toBe(local)
  // And it is here after a reload, too.
  const { adoptFileIds } = await import('./diagrams.ts')
  adoptFileIds(saved)
  expect(localSystemOf('file-top')).toBe(local)
})

it('a landing writes the address that names where it is', async () => {
  await now().open('fraud')
  expect(pushes[0]).toMatchObject({ id: 'fraud', url: '/?system=s1&diagram=fraud' })
  // The move the browser chose writes nothing new; the address it arrived at is already right.
  pushes = []
  await now().historyTo('ledger', [{ diagram: 'top', name: 'Payments overview', block: null }, { diagram: 'ledger', name: 'Ledger, inside', block: 'ledger' }], null)
  expect(pushes).toHaveLength(0)
})

it('a history entry naming a diagram that went comes back to the nearest survivor above it', async () => {
  // The visitor stands in a diagram that is kept; what the entry names went from another tab.
  await now().open('ledger')
  const saved = (await import('../io/storage.ts')).loadSaved(storage).saved!
  ;(await import('../io/storage.ts')).saveSaved({ ...saved, diagrams: saved.diagrams.filter((one) => one.id !== 'fraud' && one.id !== 'authorization') }, storage)
  pushes = []
  await now().historyPop({ id: 'fraud', trail: stopsOfFraud, pick: null, systemId: 's1' })
  expect(now().id).toBe('payment-api')
  expect(now().trail.map((stop) => stop.diagram)).toEqual(['top'])
  // The stale address is stood in place of, never written anew, and the person is told why they are where they are.
  expect(pushes).toHaveLength(0)
  expect(replaces.at(-1)).toMatchObject({ id: 'payment-api', url: '/?system=s1&diagram=payment-api' })
  expect(useUi.getState().toasts.at(-1)?.message).toContain("isn't in this browser")
})

it('a stale entry whose nearest survivor is already on screen still mends the address', async () => {
  // The deletion itself landed on the survivor: the person stands where Back is about to name,
  // and the address the browser put back still names the diagram that went. The mend is the
  // survivor's own address stood in the stale entry's place — never a new entry.
  await now().open('authorization')
  const saved = (await import('../io/storage.ts')).loadSaved(storage).saved!
  ;(await import('../io/storage.ts')).saveSaved({ ...saved, diagrams: saved.diagrams.filter((one) => one.id !== 'fraud') }, storage)
  pushes = []
  replaces = []
  await now().historyPop({ id: 'fraud', trail: stopsOfFraud, pick: null, systemId: 's1' })
  expect(now().id).toBe('authorization')
  expect(pushes).toHaveLength(0)
  expect(replaces.at(-1)).toMatchObject({ id: 'authorization', url: '/?system=s1&diagram=authorization' })
  expect(useUi.getState().toasts.at(-1)?.message).toContain("isn't in this browser")
})

it('a Back to an entry of a diagram that has since moved takes the way and the address from the tree as it stands', async () => {
  // The entry was written when the diagram stood at the top of its own system. Since, it has been
  // moved beneath another: Back must not restore the old way and the old address — the tree says
  // where it hangs now, and the stale entry is stood in place of, never pushed again.
  const kept = (await import('../io/storage.ts')).loadSaved(storage).saved!
  const chat = stored('chat-root', 'Chat overview', [node('q2', 'queue')], { systemId: 's2' })
  ;(await import('../io/storage.ts')).saveSaved(
    { ...kept, diagrams: [...kept.diagrams, chat], systems: { ...kept.systems, s2: systemRecord('s2', 'Chat', 'chat-root') } },
    storage,
  )
  await now().open('ledger')
  expect(await now().setChildBlock('ledger', 'chat-root', 'q2')).toBe(true)
  pushes = []
  replaces = []
  // Back to the entry as it was written before the move: alone at the top of the payments system.
  await now().historyPop({ id: 'ledger', trail: [], pick: null, systemId: 's1' })
  expect(now().id).toBe('ledger')
  // The way is the tree's now: the ledger hangs from the chat system's root.
  expect(now().trail.map((stop) => stop.diagram)).toEqual(['chat-root'])
  expect(pushes).toHaveLength(0)
  expect(replaces.at(-1)).toMatchObject({ id: 'ledger', systemId: 's2', url: '/?system=s2&diagram=ledger' })
})

it('a Back to an entry of a diagram other than the one on screen mends the address in place too', async () => {
  // The moved diagram is not the one the entry names: the entry's own diagram still stands where it
  // did, and the restore still says where it lives by the tree, in the entry's own place.
  const kept = (await import('../io/storage.ts')).loadSaved(storage).saved!
  const chat = stored('chat-root', 'Chat overview', [node('q2', 'queue')], { systemId: 's2' })
  ;(await import('../io/storage.ts')).saveSaved(
    { ...kept, diagrams: [...kept.diagrams, chat], systems: { ...kept.systems, s2: systemRecord('s2', 'Chat', 'chat-root') } },
    storage,
  )
  await now().open('ledger')
  expect(await now().setChildBlock('ledger', 'chat-root', 'q2')).toBe(true)
  pushes = []
  replaces = []
  await now().historyPop({ id: 'top', trail: [], pick: null, systemId: 's1' })
  expect(now().id).toBe('top')
  expect(now().trail).toEqual([])
  expect(pushes).toHaveLength(0)
  expect(replaces.at(-1)).toMatchObject({ id: 'top', systemId: 's1', url: '/?system=s1&diagram=top' })
})

it('a Back and a Forward in one breath land where the browser ended', async () => {
  // The browser fires both popstates while the first landing is still under way. Where it finally
  // stands is where the person ends: the landing that names the diagram the older landing is still
  // walking to is never read as "already on screen" and dropped.
  await now().open('payment-api')
  pushes = []
  const goingBack = now().historyPop({ id: 'top', trail: [], pick: null, systemId: 's1' })
  await now().historyPop({ id: 'payment-api', trail: [{ diagram: 'top', name: 'Payments overview', block: null }], pick: null, systemId: 's1' })
  await goingBack
  expect(now().id).toBe('payment-api')
  expect(pushes).toHaveLength(0)
})

it('a history entry whose way is gone entirely lands in the last system here', async () => {
  // A second system is kept, and is the one visited last; the entry names the payments chain, gone.
  const kept = (await import('../io/storage.ts')).loadSaved(storage).saved!
  const chat = stored('chat-root', 'Chat overview', [node('q', 'queue')], { systemId: 's2' })
  ;(await import('../io/storage.ts')).saveSaved(
    {
      ...kept,
      diagrams: [...kept.diagrams.filter((one) => one.systemId !== 's1'), chat],
      systems: { s2: systemRecord('s2', 'Chat', 'chat-root', { lastOpenedDiagramId: 'chat-root' }) },
      lastOpenedSystemId: 's2',
    },
    storage,
  )
  await now().open('chat-root')
  pushes = []
  await now().historyPop({ id: 'fraud', trail: [], pick: null, systemId: 's1' })
  expect(now().id).toBe('chat-root')
  expect(pushes).toHaveLength(0)
  expect(useUi.getState().toasts.at(-1)?.message).toContain("isn't in this browser")
})

it('overlapping browser pops settle on the last one without letting an earlier pop overwrite it', async () => {
  await now().open('authorization')
  pushes = []
  await Promise.all([
    now().historyPop({ id: 'top', trail: [], pick: null, systemId: 's1' }),
    now().historyPop({ id: 'fraud', trail: stopsOfFraud, pick: null, systemId: 's1' }),
  ])
  expect(now().id).toBe('fraud')
  expect(pushes).toHaveLength(0)
})

it('reimporting an exported multi-diagram system into the same browser creates a distinct system with valid tree', async () => {
  const { newSystem } = await import('../io/diagrams.ts')
  const { loadSaved } = await import('../io/storage.ts')
  const { treeProblems } = await import('../io/systems.ts')
  const { bundleText } = await import('../io/importExport.ts')
  const { linkedDiagrams, systemsCovering } = await import('../io/diagrams.ts')
  const { localSystemOf } = await import('./diagrams.ts')

  // Build a 5-diagram system where system.id !== rootDiagramId and lastOpenedDiagramId is a child.
  const base = loadSaved(storage).saved!
  const made = newSystem(base, [])
  const sysId = made.system.id
  const rootId = made.diagram.id
  const d2 = stored('exp-2', 'Service A, inside', [node('b2', 'service')], { systemId: sysId, parent: { diagramId: rootId, blockId: 'a1' } })
  const d3 = stored('exp-3', 'Service B, inside', [node('b3', 'service')], { systemId: sysId, parent: { diagramId: d2.id, blockId: 'b2' } })
  const d4 = stored('exp-4', 'Service C, inside', [node('b4', 'service')], { systemId: sysId, parent: { diagramId: d3.id, blockId: 'b3' } })
  const d5 = stored('exp-5', 'Service D, inside', [node('b5', 'service')], { systemId: sysId, parent: { diagramId: d4.id, blockId: 'b4' } })
  const rootWithBlock = { ...made.diagram, model: { ...made.diagram.model, nodes: [node('a1', 'service')] } }
  const seeded: typeof base = {
    ...made.saved,
    diagrams: [...made.saved.diagrams.filter((d) => d.id !== rootId), rootWithBlock, d2, d3, d4, d5],
    systems: { ...made.saved.systems, [sysId]: { ...made.system, lastOpenedDiagramId: d3.id } },
  }
  saveSaved(seeded, storage)
  const linked = linkedDiagrams(seeded, rootId)
  const exported = bundleText(linked, systemsCovering(linked, Object.values(seeded.systems)))

  const imported = await now().importFile(new File([exported], 'system.json', { type: 'application/json' }))
  expect(imported).toBe(true)

  const after = loadSaved(storage).saved!
  expect(treeProblems(after)).toEqual([])
  const importedSysId = localSystemOf(sysId)
  expect(importedSysId).toBeDefined()
  expect(importedSysId).not.toBe(sysId)
  expect(after.systems[importedSysId!]).toBeDefined()
  expect(after.systems[importedSysId!]!.rootDiagramId).not.toBe(rootId)
  expect(after.systems[importedSysId!]!.lastOpenedDiagramId).not.toBe(d3.id)
  expect(after.diagrams.some((d) => d.id === after.systems[importedSysId!]!.lastOpenedDiagramId && d.systemId === importedSysId)).toBe(true)
})

it('an overlapping history pop followed by a drill-in settles on the drill-in', async () => {
  await now().open('payment-api')
  await Promise.all([
    now().historyPop({ id: 'top', trail: [], pick: null, systemId: 's1' }),
    now().openFrom('auth'),
  ])
  expect(now().id).toBe('authorization')
})

it('awaiting a queued open does not resolve before the requested diagram is on screen', async () => {
  const first = now().open('ledger')
  const second = now().open('fraud')
  await second
  expect(now().id).toBe('fraud')
  await first
})

it('a refused importFile leaves systemIds, fileIds and toast clean', async () => {
  const realSetItem = storage.setItem.bind(storage)
  storage.setItem = () => {
    throw new Error('full')
  }
  useUi.getState().clearToasts()
  const ok = await now().importFile(
    new File(
      [
        JSON.stringify({
          version: 2,
          systems: [{ id: 'ext-sys', name: 'Orders', rootDiagramId: 'ext-top', createdAt: '2026-12-15T00:00:00.000Z', updatedAt: '2026-12-15T00:00:00.000Z' }],
          diagrams: [{ id: 'ext-top', name: 'Orders', systemId: 'ext-sys', parent: null, model: { version: 1, nodes: [node('api', 'service')], edges: [], layout: {} } }],
        }),
      ],
      'orders.json',
      { type: 'application/json' },
    ),
  )
  storage.setItem = realSetItem

  expect(ok).toBe(false)
  const { localSystemOf } = await import('./diagrams.ts')
  expect(localSystemOf('ext-sys')).toBeUndefined()
  expect(useUi.getState().toasts.some((toast) => toast.tone === 'success')).toBe(false)
})

it('sharing a nested subtree or a single nested leaf produces an importable valid tree', async () => {
  const { loadSaved } = await import('../io/storage.ts')
  const { treeProblems } = await import('../io/systems.ts')

  // Nested subtree (payment-api -> authorization -> fraud).
  await now().open('payment-api')
  const subtreeText = now().toTeamJson()
  expect(await now().importFile(new File([subtreeText], 'subtree.json', { type: 'application/json' }))).toBe(true)
  expect(treeProblems(loadSaved(storage).saved!)).toEqual([])

  // Single-diagram team share of a nested leaf (fraud).
  await now().open('fraud')
  const leafText = now().toTeamJson()
  expect(await now().openTeamVersion('share-leaf', 1, leafText)).toBe(true)
  expect(treeProblems(loadSaved(storage).saved!)).toEqual([])
})

it('opens the exact block even when the overview already has its diagram loaded', async () => {
  await now().open('payment-api')
  useUi.getState().setOverview(true, 'diagrams')
  await now().open('payment-api', { pick: 'auth' })
  expect(useUi.getState().overview).toBe(false)
  expect(useUi.getState().selected.nodes).toEqual(['auth'])
  expect(pushes.at(-1)).toMatchObject({ id: 'payment-api', pick: 'auth' })
})

it('restores the overview tab without adding a history entry, even across diagrams', async () => {
  await now().open('ledger')
  const count = pushes.length
  await now().historyPop({ id: 'payment-api', trail: [], systemId: 's1', overview: 'journeys' })
  expect(useUi.getState()).toMatchObject({ overview: true, overviewTab: 'journeys' })
  expect(replaces.at(-1)?.url).toContain('overview=journeys')
  await now().historyPop({ id: 'payment-api', trail: [], systemId: 's1', pick: 'auth' })
  expect(useUi.getState().overview).toBe(false)
  expect(replaces.at(-1)?.url).not.toContain('overview=')
  expect(pushes).toHaveLength(count)
})

it('a named view opens the diagram it names, with the same way back through its block', async () => {
  // A view hangs from the api block beside its inside, named in the block's views (roadmap #199).
  const system = systemRecord('s1', 'Payments', 'top')
  const top = stored('top', 'Payments overview', [{ ...node('api', 'service'), opens: 'payment-api', views: [{ label: 'Deployment', diagram: 'deployed' }] }], { systemId: 's1' })
  const api = stored('payment-api', 'Payment API, inside', [node('auth', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
  const deployed = stored('deployed', 'Payment API, deployed', [node('vm', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
  saveSaved(savedWith([top, api, deployed], { systems: { s1: system }, open: 'top' }), storage)
  now().adopt({
    id: 'top',
    name: 'Payments overview',
    viewport: null,
    listing: [top, api, deployed].map((diagram, at) => ({ id: diagram.id, name: diagram.name, savedAt: at + 1 })),
  })

  await now().openFrom('api', { view: 'deployed' })

  expect(now().id).toBe('deployed')
  // The way back is the block's, exactly as going into the inside wrote it.
  expect(now().trail.map((stop) => stop.diagram)).toEqual(['top'])
  expect(now().trail[0]?.block).toBe('api')
  // Up goes to the parent the tree names, as it does from the inside.
  await now().up()
  expect(now().id).toBe('top')
})

it('a named view comes back to the block that opened it, though the tree hangs it from another', async () => {
  const system = systemRecord('s1', 'Payments', 'top')
  const top = stored('top', 'Payments overview', [
    { ...node('api', 'service'), views: [{ label: 'Deployment', diagram: 'deployed' }] },
    node('other', 'service'),
  ], { systemId: 's1' })
  // The view hangs from another block than the one that names it: two blocks may name the same view.
  const deployed = stored('deployed', 'Payment API, deployed', [node('vm', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'other' } })
  saveSaved(savedWith([top, deployed], { systems: { s1: system }, open: 'top' }), storage)
  now().adopt({
    id: 'top',
    name: 'Payments overview',
    viewport: null,
    listing: [top, deployed].map((diagram, at) => ({ id: diagram.id, name: diagram.name, savedAt: at + 1 })),
  })

  await now().openFrom('api', { view: 'deployed' })
  expect(now().trail.at(-1)).toMatchObject({ diagram: 'top', block: 'api', view: true })

  await now().up()

  expect(now().id).toBe('top')
  // The opener is picked, not the block the view structurally hangs from.
  expect(useUi.getState().selected.nodes).toEqual(['api'])
})

it('opens the inside of a block one step, whatever views hang beside it, and opens nothing for a block whose views name no kept diagram', async () => {
  const system = systemRecord('s1', 'Payments', 'top')
  const top = stored('top', 'Payments overview', [
    { ...node('api', 'service'), opens: 'payment-api', views: [{ label: 'Deployment', diagram: 'deployed' }] },
    { ...node('ghost', 'service'), views: [{ label: 'Ghost view', diagram: 'nowhere' }] },
  ], { systemId: 's1' })
  const api = stored('payment-api', 'Payment API, inside', [node('auth', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
  const deployed = stored('deployed', 'Payment API, deployed', [node('vm', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
  saveSaved(savedWith([top, api, deployed], { systems: { s1: system }, open: 'top' }), storage)
  now().adopt({
    id: 'top',
    name: 'Payments overview',
    viewport: null,
    listing: [top, api, deployed].map((diagram, at) => ({ id: diagram.id, name: diagram.name, savedAt: at + 1 })),
  })

  await now().openFrom('api')
  expect(now().id).toBe('payment-api')

  // The ghost's view names a diagram that is not kept: the block opens nothing, and the visitor stays.
  await now().up()
  await now().openFrom('ghost', { view: 'nowhere' })
  expect(now().id).toBe('top')
})

it('a shared view opened from a block that is not its structural parent goes back to its opener', async () => {
  // The view hangs from the api block of the top, its structural way, and the auth block inside the
  // payment API names the very same diagram as a view (roadmap #199). Opening it from there, the
  // visit is the way: up returns to the block it was opened from, not to the structural parent.
  const system = systemRecord('s1', 'Payments', 'top')
  const top = stored('top', 'Payments overview', [{ ...node('api', 'service'), opens: 'payment-api' }, node('ledger', 'service')], { systemId: 's1' })
  const api = stored('payment-api', 'Payment API, inside', [{ ...node('auth', 'service'), views: [{ label: 'Deployment', diagram: 'deployed' }] }], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
  const deployed = stored('deployed', 'Payment API, deployed', [node('vm', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
  saveSaved(savedWith([top, api, deployed], { systems: { s1: system }, open: 'top' }), storage)
  now().adopt({
    id: 'top',
    name: 'Payments overview',
    viewport: null,
    listing: [top, api, deployed].map((diagram, at) => ({ id: diagram.id, name: diagram.name, savedAt: at + 1 })),
  })

  await now().open('payment-api')
  await now().openFrom('auth', { view: 'deployed' })
  expect(now().id).toBe('deployed')

  await now().up()
  expect(now().id).toBe('payment-api')
})

it('after history restoration a named view comes back to the block that opened it, though the tree hangs it from another', async () => {
  const system = systemRecord('s1', 'Payments', 'top')
  const top = stored('top', 'Payments overview', [
    { ...node('api', 'service'), views: [{ label: 'Deployment', diagram: 'deployed' }] },
    node('other', 'service'),
  ], { systemId: 's1' })
  // The view hangs from another block than the one that names it: two blocks may name the same view.
  const deployed = stored('deployed', 'Payment API, deployed', [node('vm', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'other' } })
  saveSaved(savedWith([top, deployed], { systems: { s1: system }, open: 'top' }), storage)
  now().adopt({
    id: 'top',
    name: 'Payments overview',
    viewport: null,
    listing: [top, deployed].map((diagram, at) => ({ id: diagram.id, name: diagram.name, savedAt: at + 1 })),
  })

  await now().openFrom('api', { view: 'deployed' })
  expect(now().trail.at(-1)).toMatchObject({ diagram: 'top', block: 'api', view: true })

  const entry = pushes.at(-1)
  await now().up()
  await now().historyPop(entry)
  expect(now().id).toBe('deployed')
  await now().up()

  expect(now().id).toBe('top')
  // The opener is picked, not the block the view structurally hangs from.
  expect(useUi.getState().selected.nodes).toEqual(['api'])
})

it('after child navigation a named view comes back to the block that opened it, though the tree hangs it from another', async () => {
  const system = systemRecord('s1', 'Payments', 'top')
  const top = stored('top', 'Payments overview', [
    { ...node('api', 'service'), views: [{ label: 'Deployment', diagram: 'deployed' }] },
    node('other', 'service'),
  ], { systemId: 's1' })
  // The view hangs from another block than the one that names it: two blocks may name the same view.
  const deployed = stored('deployed', 'Payment API, deployed', [node('vm', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'other' } })
  const child = stored('child', 'Child', [], { systemId: 's1', parent: { diagramId: 'deployed', blockId: 'vm' } })
  saveSaved(savedWith([top, deployed, child], { systems: { s1: system }, open: 'top' }), storage)
  now().adopt({
    id: 'top',
    name: 'Payments overview',
    viewport: null,
    listing: [top, deployed].map((diagram, at) => ({ id: diagram.id, name: diagram.name, savedAt: at + 1 })),
  })

  await now().openFrom('api', { view: 'deployed' })
  expect(now().trail.at(-1)).toMatchObject({ diagram: 'top', block: 'api', view: true })

  await now().openFrom('vm')
  expect(now().id).toBe('child')
  await now().up()
  expect(now().id).toBe('deployed')
  await now().up()

  expect(now().id).toBe('top')
  // The opener is picked, not the block the view structurally hangs from.
  expect(useUi.getState().selected.nodes).toEqual(['api'])
})

it('after two consecutive named views a named view comes back to the block that opened it, though the tree hangs it from another', async () => {
  const system = systemRecord('s1', 'Payments', 'top')
  const top = stored('top', 'Payments overview', [
    { ...node('api', 'service'), views: [{ label: 'Deployment', diagram: 'deployed' }] },
    node('other', 'service'),
  ], { systemId: 's1' })
  // The view hangs from another block than the one that names it: two blocks may name the same view.
  const deployed = stored('deployed', 'Payment API, deployed', [{ ...node('vm', 'service'), views: [{ label: 'Detail', diagram: 'child' }] }], { systemId: 's1', parent: { diagramId: 'top', blockId: 'other' } })
  const child = stored('child', 'Child', [], { systemId: 's1', parent: { diagramId: 'deployed', blockId: 'vm' } })
  saveSaved(savedWith([top, deployed, child], { systems: { s1: system }, open: 'top' }), storage)
  now().adopt({
    id: 'top',
    name: 'Payments overview',
    viewport: null,
    listing: [top, deployed].map((diagram, at) => ({ id: diagram.id, name: diagram.name, savedAt: at + 1 })),
  })

  await now().openFrom('api', { view: 'deployed' })
  expect(now().trail.at(-1)).toMatchObject({ diagram: 'top', block: 'api', view: true })

  await now().openFrom('vm', { view: 'child' })
  expect(now().id).toBe('child')
  await now().up()
  expect(now().id).toBe('deployed')
  await now().up()

  expect(now().id).toBe('top')
  // The opener is picked, not the block the view structurally hangs from.
  expect(useUi.getState().selected.nodes).toEqual(['api'])
})

it('after clicking the parent breadcrumb a named view comes back to the block that opened it, though the tree hangs it from another', async () => {
  const system = systemRecord('s1', 'Payments', 'top')
  const top = stored('top', 'Payments overview', [
    { ...node('api', 'service'), views: [{ label: 'Deployment', diagram: 'deployed' }] },
    node('other', 'service'),
  ], { systemId: 's1' })
  // The view hangs from another block than the one that names it: two blocks may name the same view.
  const deployed = stored('deployed', 'Payment API, deployed', [node('vm', 'service')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'other' } })
  const child = stored('child', 'Child', [], { systemId: 's1', parent: { diagramId: 'deployed', blockId: 'vm' } })
  saveSaved(savedWith([top, deployed, child], { systems: { s1: system }, open: 'top' }), storage)
  now().adopt({
    id: 'top',
    name: 'Payments overview',
    viewport: null,
    listing: [top, deployed].map((diagram, at) => ({ id: diagram.id, name: diagram.name, savedAt: at + 1 })),
  })

  await now().openFrom('api', { view: 'deployed' })
  expect(now().trail.at(-1)).toMatchObject({ diagram: 'top', block: 'api', view: true })

  await now().openFrom('vm')
  expect(now().id).toBe('child')
  await now().open('deployed', { pick: 'vm' })
  expect(now().id).toBe('deployed')
  await now().up()

  expect(now().id).toBe('top')
  // The opener is picked, not the block the view structurally hangs from.
  expect(useUi.getState().selected.nodes).toEqual(['api'])
})

