import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Stop } from '../io/storage.ts'
import { saveSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import { forgetContentSeqs } from './editClock.ts'
import { forgetSteps } from './structural.ts'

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

/** The browser's history, as counts, so the tests can see what a landing did to it. */
let pushes: { id: string }[]
function watchBrowser(): void {
  pushes = []
  vi.stubGlobal('history', {
    state: null,
    back: () => undefined,
    forward: () => undefined,
    go: () => undefined,
    pushState: (state: unknown) => pushes.push(state as { id: string }),
    replaceState: () => undefined,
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
  storage = fakeStorage()
  useDiagramStorage(storage)
  useDiagrams.setState(createDiagramsState(), true)
  forgetSteps()
  forgetContentSeqs()
  watchBrowser()
  seedWay()
})

it('up opens the parent the tree names, even when the visits do not', async () => {
  console.log('PROBE open fraud from', now().id, 'kept:', (await import('../io/storage.ts')).loadSaved(storage).saved?.diagrams.map((d) => d.id))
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
