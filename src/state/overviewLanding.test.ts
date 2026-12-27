import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { saveSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { createDiagramsState, useDiagramStorage, useDiagrams } from './diagrams.ts'
import { arrivedAtNamesOpenDiagram, markOverviewLanding, phoneOpensOnOverview, visitOverview } from './overviewNavigation.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'

/*
 * Where a diagram opens on a phone-sized screen: a whole system that was never read here opens as the system overview,
 * because a first fit of a big drawing shrinks it below reading size — on the 21 public examples at 390 wide it sat
 * between 7 and 20 per cent. A diagram inside the tree, a block picked out by a deep link, and a diagram whose overview
 * landing has had its chance once already are asks for the drawing, and keep it.
 */

const now = () => useDiagrams.getState()

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

/** A window 390 wide: phone-sized, as the layout asks with its one momentary question. */
const atPhoneSize = () => vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(max-width: 599px)' }) })

let storage: StorageLike
let pushes: { id: string }[]

function watchBrowser(): void {
  pushes = []
  vi.stubGlobal('location', { pathname: '/', search: '', hash: '' })
  vi.stubGlobal('history', {
    state: null,
    back: () => undefined,
    forward: () => undefined,
    go: () => undefined,
    pushState: (state: unknown) => pushes.push({ ...(state as { id: string }) }),
    replaceState: () => undefined,
  })
}

/** Keeps one system of two diagrams, the top of it open with no view of its own. */
function seed(): void {
  const system = systemRecord('s1', 'Payments', 'top')
  const top = stored('top', 'Payments overview', [node('api', 'service'), node('db', 'database')], { systemId: 's1' })
  const ledger = stored('ledger', 'Ledger', [node('book', 'database')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
  saveSaved(savedWith([top, ledger], { systems: { s1: system }, open: 'top' }), storage)
  now().adopt({
    id: 'top',
    name: 'Payments overview',
    viewport: null,
    listing: [top, ledger].map((diagram, at) => ({ id: diagram.id, name: diagram.name, savedAt: at + 1 })),
  })
}

beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  useUi.setState({
    toasts: [],
    overview: false,
    overviewTab: 'home',
    tab: 'review',
    panelOpen: true,
    selected: { nodes: [], edges: [] },
    presenting: null,
  })
  storage = fakeStorage()
  useDiagramStorage(storage)
  useDiagrams.setState(createDiagramsState(), true)
  watchBrowser()
  seed()
})

afterEach(() => {
  vi.unstubAllGlobals()
})

it('opens the overview of a system just opened on a phone', async () => {
  atPhoneSize()
  await now().open('top')
  expect(phoneOpensOnOverview()).toBe(true)
})

it('keeps the drawing for a diagram inside the tree, and for one a deep link named (&d=)', async () => {
  atPhoneSize()
  await now().open('ledger')
  expect(now().trail.length).toBeGreaterThan(0)
  expect(phoneOpensOnOverview()).toBe(false)
})

it('keeps the drawing while a deep link has a block picked out (&b=)', async () => {
  atPhoneSize()
  await now().open('top')
  useUi.getState().select({ nodes: ['api'] })
  expect(phoneOpensOnOverview()).toBe(false)
})

it('opens the drawing again once the overview landing has had its chance, as after a resume', async () => {
  atPhoneSize()
  await now().open('top')
  visitOverview('home')
  expect(useUi.getState().overview).toBe(true)
  markOverviewLanding('top')
  useUi.setState({ overview: false })
  expect(phoneOpensOnOverview()).toBe(false)
  // A diagram never landed on keeps its landing: another example opened in the same visit is asked about anew.
  await now().open('ledger')
  expect(phoneOpensOnOverview()).toBe(false)
})

it('keeps the drawing on a desk, whatever the drawing would shrink to', async () => {
  await now().open('top')
  expect(phoneOpensOnOverview()).toBe(false)
})

it('keeps the drawing while a talk is on', async () => {
  atPhoneSize()
  await now().open('top')
  useUi.setState({ presenting: { flowId: 'demo', index: 0, away: null } })
  expect(phoneOpensOnOverview()).toBe(false)
})

it('keeps the drawing the page arrived at by name, as a local route or a share link names it', () => {
  // A local route names the open diagram by the id it has here.
  expect(arrivedAtNamesOpenDiagram({ search: '?system=s1&diagram=top', hash: '' }, 'top')).toBe(true)
  expect(arrivedAtNamesOpenDiagram({ search: '?example=payments-platform&d=top', hash: '' }, 'top')).toBe(true)
  // A share link names it by the id it had in the file, where opening gave no other.
  expect(arrivedAtNamesOpenDiagram({ search: '', hash: '#s=abc123xyz&k=key&d=top' }, 'top')).toBe(true)
  // A link naming another drawing of the system is no ask for this one.
  expect(arrivedAtNamesOpenDiagram({ search: '?system=s1&diagram=ledger', hash: '' }, 'top')).toBe(false)
  // And an address naming no drawing at all leaves the landing free.
  expect(arrivedAtNamesOpenDiagram({ search: '?example=payments-platform', hash: '' }, 'top')).toBe(false)
  expect(arrivedAtNamesOpenDiagram(null, 'top')).toBe(false)
})

it('records the visit the landing stands in front of, so Back returns to the drawing', async () => {
  atPhoneSize()
  await now().open('top')
  visitOverview('home')
  expect(pushes.at(-1)).toMatchObject({ id: 'top', overview: 'home' })
})
