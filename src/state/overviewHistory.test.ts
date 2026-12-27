import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { loadSaved, saveSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { edge, model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import type { Step } from '../model/types.ts'
import { createDiagramsState, currentSystemId, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { previewJourney } from './diagramNav.ts'
import { forgetContentSeqs } from './editClock.ts'
import { resumeDiagram, visitOverview, visitSystem } from './overviewNavigation.ts'
import { createInitialState, useDiagram } from './store.ts'
import { jumpTo } from '../panels/overviewJump.ts'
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

type Seen = {
  id: string
  url: string
  pick?: string | null
  journey?: string
  journeyStep?: string | null
  tab?: string
  panelOpen?: boolean
  selected?: { nodes: string[]; edges: string[] }
  systemId?: string
  overview?: string
}
let pushes: Seen[]
let replaces: Seen[]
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
    ...model([node('api', 'service'), node('db', 'database')], [edge('api', 'db')]),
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
    reviewMarks: true,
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
  // The editor is somewhere else entirely when the older entry, which kept no tab, comes back.
  useUi.setState({ tab: 'review', flowId: null, stepId: null, panelOpen: false })
  pushes = []
  replaces = []

  await now().historyPop({ id: 'top', trail: [], pick: null, systemId: 's1', journey: 'flow', journeyStep: 's2' })

  expect(now().id).toBe('top')
  expect(useUi.getState()).toMatchObject({ tab: 'flows', flowId: 'flow', stepId: 's2', panelOpen: false })
  expect(pushes).toHaveLength(0)
})

it('a legacy return to a journey on the diagram already on screen opens the Flows tab', async () => {
  await now().open('top')
  useUi.setState({ tab: 'review', flowId: null, stepId: null })

  await now().historyPop({ id: 'top', trail: [], pick: null, systemId: 's1', journey: 'flow', journeyStep: 's2' })

  expect(useUi.getState()).toMatchObject({ tab: 'flows', flowId: 'flow', stepId: 's2' })
})

it('back twice from a journey picked in the overview leaves no step highlighted', async () => {
  await now().open('top')
  pushes = []
  replaces = []

  visitOverview('home')
  const diagramVisit = replaces.at(-1)!
  const overviewVisit = pushes.at(-1)!
  resumeDiagram()
  previewJourney('top', 'flow')
  expect(useUi.getState().stepId).toBe('s1')

  await now().historyPop(overviewVisit)
  await now().historyPop(diagramVisit)

  expect(now().id).toBe('top')
  expect(useUi.getState()).toMatchObject({ overview: false, tab: 'review', flowId: null, stepId: null })
})

it('back to a flows visit that had no step picked highlights none', async () => {
  await now().open('top')
  useUi.setState({ tab: 'flows', flowId: 'flow', stepId: null })

  visitOverview('home')
  const diagramVisit = replaces.at(-1)!
  expect(diagramVisit).toMatchObject({ journey: 'flow', journeyStep: null })
  resumeDiagram()

  await now().historyPop(diagramVisit)

  expect(useUi.getState()).toMatchObject({ tab: 'flows', flowId: 'flow', stepId: null })
})

it('back to an overview and resuming keeps the journey step previewed before it', async () => {
  await now().open('top')
  previewJourney('top', 'flow', { stepId: 's2' })
  visitOverview('home')

  await now().open('ledger')
  const overviewVisit = replaces.at(-1)!
  expect(overviewVisit).toMatchObject({ id: 'top', overview: 'home', journey: 'flow', journeyStep: 's2' })

  await now().historyPop(overviewVisit)

  expect(now().id).toBe('top')
  expect(useUi.getState()).toMatchObject({ overview: true, tab: 'flows', flowId: 'flow', stepId: 's2' })

  pushes = []
  resumeDiagram()

  expect(useUi.getState()).toMatchObject({ overview: false, stepId: 's2' })
  expect(pushes.at(-1)).toMatchObject({ journey: 'flow', journeyStep: 's2' })
})

it('a question opened from the overview review is still the selection after back and forward', async () => {
  await now().open('top')
  visitOverview('review')
  pushes = []
  replaces = []

  await jumpTo('top', 'api', 'q1', loadSaved(storage).saved!.diagrams)
  const landed = replaces.at(-1)!
  expect(landed).toMatchObject({ id: 'top', pick: 'api', tab: 'review', selected: { nodes: ['api'], edges: [] } })

  await now().historyPop({ id: 'top', trail: [], pick: null, systemId: 's1', overview: 'review' })
  expect(useUi.getState().overview).toBe(true)

  await now().historyPop(landed)

  expect(useUi.getState()).toMatchObject({ overview: false, tab: 'review', selected: { nodes: ['api'], edges: [] } })
})

it('restores the selection and tab the departing diagram was left with', async () => {
  await now().open('top')
  useUi.getState().select({ nodes: ['api', 'db'], edges: ['api->db'] })
  useUi.getState().setTab('properties')

  await now().open('ledger')
  const departure = replaces.at(-1)!
  expect(departure).toMatchObject({ id: 'top', tab: 'properties', selected: { nodes: ['api', 'db'], edges: ['api->db'] } })

  await now().historyPop(departure)

  expect(now().id).toBe('top')
  expect(useUi.getState()).toMatchObject({ tab: 'properties', selected: { nodes: ['api', 'db'], edges: ['api->db'] } })
})

it('restores whether the side panel was open', async () => {
  await now().open('top')
  useUi.setState({ panelOpen: false })

  await now().open('ledger')
  const departure = replaces.at(-1)!
  expect(departure).toMatchObject({ id: 'top', panelOpen: false })

  useUi.setState({ panelOpen: true })
  await now().historyPop(departure)

  expect(now().id).toBe('top')
  expect(useUi.getState().panelOpen).toBe(false)

  // And on the diagram already on screen.
  useUi.setState({ panelOpen: true })
  await now().historyPop({ id: 'top', trail: [], pick: null, systemId: 's1', panelOpen: false })

  expect(useUi.getState().panelOpen).toBe(false)
})

it('an open that names the diagram already on screen restores the tab, panel and selection it names', async () => {
  await now().open('top')

  await now().open('top', { selected: { nodes: ['db'], edges: [] }, tab: 'review', panelOpen: false })

  expect(useUi.getState()).toMatchObject({ tab: 'review', panelOpen: false, selected: { nodes: ['db'], edges: [] } })

  await now().open('top', { selected: { nodes: ['gone', 'api'], edges: ['gone-edge'] } })

  expect(useUi.getState()).toMatchObject({ tab: 'properties', selected: { nodes: ['api'], edges: [] } })
})

it('the last of two opens racing to the diagram on screen is the one that lands', async () => {
  await now().open('top')

  const first = now().open('top', { selected: { nodes: ['api'], edges: [] }, tab: 'properties' })
  const second = now().open('top', { selected: { nodes: ['db'], edges: [] }, tab: 'review' })
  await Promise.all([first, second])

  expect(useUi.getState()).toMatchObject({ tab: 'review', selected: { nodes: ['db'], edges: [] } })
})

it('restores an empty selection and tab on the diagram already on screen', async () => {
  await now().open('top')
  useUi.getState().select({ nodes: ['api'] })
  useUi.getState().setTab('properties')

  await now().historyPop({ id: 'top', trail: [], pick: 'api', systemId: 's1', tab: 'review', selected: { nodes: [], edges: [] } })

  expect(useUi.getState()).toMatchObject({ tab: 'review', selected: { nodes: [], edges: [] } })
})

it('clears the selection when a legacy return names no block to pick', async () => {
  await now().open('top')
  useUi.getState().select({ nodes: ['api'] })

  await now().historyPop({ id: 'top', trail: [], pick: null, systemId: 's1' })

  expect(useUi.getState().selected).toEqual({ nodes: [], edges: [] })
})

it('drops a recorded selection for blocks and links the diagram no longer has', async () => {
  await now().open('top')

  await now().historyPop({
    id: 'top',
    trail: [],
    pick: 'api',
    systemId: 's1',
    selected: { nodes: ['api', 'gone'], edges: ['api->db', 'gone-edge'] },
  })

  expect(useUi.getState()).toMatchObject({ tab: 'properties', selected: { nodes: ['api'], edges: ['api->db'] } })

  // A return naming only what is gone leaves nothing selected, on the review tab.
  await now().historyPop({ id: 'top', trail: [], pick: null, systemId: 's1', selected: { nodes: ['gone'], edges: ['gone-edge'] } })

  expect(useUi.getState()).toMatchObject({ tab: 'review', selected: { nodes: [], edges: [] } })
})

it('drops a recorded selection for blocks the opened diagram no longer has, and records the pick it kept', async () => {
  await now().open('top')

  await now().historyPop({
    id: 'ledger',
    trail: [{ diagram: 'top', name: 'Payments overview', block: 'api' }],
    pick: null,
    systemId: 's1',
    selected: { nodes: ['book', 'gone'], edges: ['gone-edge'] },
  })

  expect(now().id).toBe('ledger')
  expect(useUi.getState()).toMatchObject({ tab: 'properties', selected: { nodes: ['book'], edges: [] } })
  expect(replaces.at(-1)).toMatchObject({ id: 'ledger', pick: 'book', selected: { nodes: ['book'], edges: [] } })
})

it('keeps the departing journey step when the person switches systems', async () => {
  const saved = loadSaved(storage).saved!
  const chat = stored('chat', 'Chat overview', [node('q', 'queue')], { systemId: 's2' })
  saveSaved({ ...saved, diagrams: [...saved.diagrams, chat], systems: { ...saved.systems, s2: systemRecord('s2', 'Chat', 'chat') } }, storage)
  await now().open('top')
  useUi.getState().select({ nodes: ['db'] })
  useUi.setState({ tab: 'flows', flowId: 'flow', stepId: 's2' })
  replaces = []

  await visitSystem('s2')
  const departure = replaces.at(-1)!

  expect(currentSystemId()).toBe('s2')
  expect(departure).toMatchObject({ id: 'top', tab: 'flows', journey: 'flow', journeyStep: 's2', selected: { nodes: ['db'], edges: [] } })
  await now().historyPop(departure)
  expect(now().id).toBe('top')
  expect(useUi.getState()).toMatchObject({ tab: 'flows', flowId: 'flow', stepId: 's2', selected: { nodes: ['db'], edges: [] } })
})

it('keeps the departing journey and overview when the person switches systems from the overview', async () => {
  const saved = loadSaved(storage).saved!
  const chat = stored('chat', 'Chat overview', [node('q', 'queue')], { systemId: 's2' })
  saveSaved({ ...saved, diagrams: [...saved.diagrams, chat], systems: { ...saved.systems, s2: systemRecord('s2', 'Chat', 'chat') } }, storage)
  await now().open('top')
  useUi.getState().select({ nodes: ['db'] })
  useUi.setState({ tab: 'flows', flowId: 'flow', stepId: 's2' })
  visitOverview('home')
  replaces = []

  await visitSystem('s2')
  const departure = replaces.at(-1)!

  expect(currentSystemId()).toBe('s2')
  expect(departure).toMatchObject({
    id: 'top',
    overview: 'home',
    tab: 'flows',
    journey: 'flow',
    journeyStep: 's2',
    selected: { nodes: ['db'], edges: [] },
  })
  await now().historyPop(departure)
  expect(now().id).toBe('top')
  expect(useUi.getState()).toMatchObject({ overview: true, overviewTab: 'home', tab: 'flows', selected: { nodes: ['db'], edges: [] } })
})

it('a journey chosen on screen still opens the review panel on its first step', async () => {
  await now().open('top')
  useUi.setState({ panelOpen: false })

  previewJourney('top', 'flow')

  expect(useUi.getState()).toMatchObject({ tab: 'flows', flowId: 'flow', stepId: 's1', panelOpen: true })
})

it('closes Share and Publish when Back opens another diagram, since they are about the one that is left', async () => {
  await now().open('ledger')
  useUi.setState({ sharing: true, publishing: true })
  await now().historyPop({ id: 'top', trail: [], pick: null, systemId: 's1' })
  expect(now().id).toBe('top')
  expect(useUi.getState()).toMatchObject({ sharing: false, publishing: false })
})

it('closes a Publish that was opened again while Back was still loading', async () => {
  await now().open('ledger')
  const back = now().historyPop({ id: 'top', trail: [], pick: null, systemId: 's1' })
  useUi.setState({ publishing: true })
  await back
  expect(now().id).toBe('top')
  expect(useUi.getState().publishing).toBe(false)
})

it('leaves Publish open, with what was typed in it, when Back opens nothing', async () => {
  await now().open('ledger')
  useUi.setState({ publishing: true })
  storage.setItem = () => { throw new Error('full') }
  await now().historyPop({ id: 'top', trail: [], pick: null, systemId: 's1' })
  expect(now().id).toBe('ledger')
  expect(useUi.getState().publishing).toBe(true)
})

it.each([true, false])('opening the latest version keeps the sheet that asked for it: %s', async (asked) => {
  useUi.setState({ sharing: false, publishing: true })
  const latest = JSON.stringify(model([node('queue', 'queue')]))
  expect(await now().openTeamVersion('abcdefghijklmnop', 2, latest, asked ? () => true : undefined)).toBe(true)
  expect(useUi.getState().publishing).toBe(asked)
})

it.each([1, 2])('opens and saves nothing when the sheet that asked for the latest closes at wait %i', async (answers) => {
  const before = storage.getItem('sruja')
  expect(before).toContain('Ledger')
  let asked = 0
  const isWanted = () => (asked += 1) < answers
  expect(await now().openTeamVersion('abcdefghijklmnop', 2, JSON.stringify(model([node('queue', 'queue')])), isWanted)).toBe(false)
  expect(asked).toBe(answers)
  expect(now().id).toBe('top')
  expect(storage.getItem('sruja')).toBe(before)
})
