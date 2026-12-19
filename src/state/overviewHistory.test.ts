import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { saveSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import type { Step } from '../model/types.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { previewJourney } from './diagramNav.ts'
import { forgetContentSeqs } from './editClock.ts'
import { resumeDiagram, visitOverview } from './overviewNavigation.ts'
import { createInitialState, useDiagram } from './store.ts'
import { forgetSteps } from './structural.ts'
import { useUi } from './ui.ts'

/*
 * What the browser's history keeps of a visit beyond the diagram: the block left selected, and
 * the journey previewed in the Flows tab with the step it was on, so Back and Forward restore
 * what was on screen rather than the start of it.
 */

const flowSteps: Step[] = [
  { id: 's1', type: 'process', caption: 'The API receives it.', nodes: ['api'] },
  { id: 's2', type: 'process', caption: 'The database keeps it.', nodes: ['db'] },
]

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

let pushes: { id: string; url: string; pick?: string | null; journey?: string; journeyStep?: string }[]
let replaces: { id: string; url: string; pick?: string | null; journey?: string; journeyStep?: string }[]
function watchBrowser(): void {
  pushes = []
  replaces = []
  vi.stubGlobal('location', { pathname: '/', search: '', hash: '' })
  vi.stubGlobal('history', {
    state: null,
    back: () => undefined,
    forward: () => undefined,
    go: () => undefined,
    pushState: (state: unknown, _title: string, url?: string) => pushes.push({ ...(state as { id: string }), url: url ?? '' }),
    replaceState: (state: unknown, _title: string, url?: string) => replaces.push({ ...(state as { id: string }), url: url ?? '' }),
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

function seed(): void {
  const withFlow = {
    ...model([node('api', 'service'), node('db', 'database')]),
    flows: [{ id: 'flow', name: 'Nightly load', steps: flowSteps }],
  }
  const system = systemRecord('s1', 'Payments', 'top')
  const top = stored('top', 'Payments overview', [node('api', 'service'), node('db', 'database')], { systemId: 's1', model: withFlow })
  const ledger = stored('ledger', 'Ledger', [node('book', 'database')], { systemId: 's1', parent: { diagramId: 'top', blockId: 'api' } })
  const all = [top, ledger]
  saveSaved(savedWith(all, { systems: { s1: system }, open: 'top' }), storage)
  now().adopt({
    id: 'top',
    name: 'Payments overview',
    viewport: null,
    listing: all.map((diagram, at) => ({ id: diagram.id, name: diagram.name, savedAt: at + 1 })),
  })
}

beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  useUi.setState({
    toasts: [],
    overview: false,
    overviewTab: 'home',
    tab: 'review',
    flowId: null,
    stepId: null,
    panelOpen: true,
    selected: { nodes: [], edges: [] },
  })
  storage = fakeStorage()
  useDiagramStorage(storage)
  useDiagrams.setState(createDiagramsState(), true)
  forgetSteps()
  forgetContentSeqs()
  watchBrowser()
  seed()
})

it('keeps the journey previewed, and its step, when the person goes to the overview and back', async () => {
  await now().open('top')
  useUi.setState({ tab: 'flows', flowId: 'flow', stepId: 's2' })

  visitOverview('home')
  expect(replaces.at(-1)).toMatchObject({ id: 'top', journey: 'flow', journeyStep: 's2' })

  pushes = []
  resumeDiagram()
  expect(pushes.at(-1)).toMatchObject({ id: 'top', journey: 'flow', journeyStep: 's2' })
})

it('names the first flow as the journey when the Flows tab names none', async () => {
  await now().open('top')
  useUi.setState({ tab: 'flows', flowId: null, stepId: 's1' })

  visitOverview('home')

  expect(replaces.at(-1)).toMatchObject({ id: 'top', journey: 'flow', journeyStep: 's1' })
})

it('records the block left selected when the overview opens the diagram already on screen', async () => {
  await now().open('top')
  useUi.getState().select({ nodes: ['api'] })
  useUi.getState().setOverview(true, 'diagrams')

  await now().open('top')

  expect(useUi.getState().overview).toBe(false)
  expect(pushes.at(-1)).toMatchObject({ id: 'top', pick: 'api' })
})

it('a history return to a journey reopens the step it was left at and leaves the panel as it was', async () => {
  await now().open('top')
  useUi.setState({ tab: 'flows', flowId: 'flow', stepId: 's2' })
  await now().open('ledger')
  useUi.setState({ panelOpen: false })
  pushes = []
  replaces = []

  await now().historyPop({ id: 'top', trail: [], pick: null, systemId: 's1', journey: 'flow', journeyStep: 's2' })

  expect(now().id).toBe('top')
  expect(useUi.getState()).toMatchObject({ tab: 'flows', flowId: 'flow', stepId: 's2', panelOpen: false })
  expect(pushes).toHaveLength(0)
})

it('a journey chosen on screen still opens the review panel on its first step', async () => {
  await now().open('top')
  useUi.setState({ panelOpen: false })

  previewJourney('top', 'flow')

  expect(useUi.getState()).toMatchObject({ tab: 'flows', flowId: 'flow', stepId: 's1', panelOpen: true })
})
