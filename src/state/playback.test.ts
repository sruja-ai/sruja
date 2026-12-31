import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_VIEWPORT, STORAGE_KEY, loadSaved, saveSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { edge, model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import type { Flow, Step } from '../model/types.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { enterDiagram, goToStep, leaveDiagram, openFromMarker, openSearchHit, openSelected, peekSelected, present, presentFromLink, recordBackUp, recordBlock, recordDraftStep, stageOf, stageWhileAway, stepPresentation, stopPresenting, stopRecording } from './playback.ts'
import { markStale, resetForTests } from './staleTab.ts'
import { createInitialState, useDiagram } from './store.ts'
import { useUi } from './ui.ts'

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

/* A lake whose collector opens a detail diagram, with a scenario of three steps: the collector, the store, and the end. */
const steps: Step[] = [
  { id: 's1', type: 'process', caption: 'The collector gathers the files.', nodes: ['svc1'] },
  { id: 's2', type: 'process', caption: 'The store keeps them.', nodes: ['db1'] },
  { id: 's3', type: 'conclusion', caption: 'That is the night.' },
]
const lakeModel = () => model([{ ...node('svc1', 'service'), opens: 'detail' }, node('db1', 'database')], [edge('svc1', 'db1', {}, 'e1')], [], [{ id: 'core', version: '1.0.0' }])
const withFlow = (): ReturnType<typeof lakeModel> => ({ ...lakeModel(), flows: [{ id: 'flow', name: 'Nightly load', steps }] })

/** The stand-in for the browser's storage, which the saved diagrams are written to before each test. */
let storage: StorageLike

beforeEach(() => {
  useDiagram.setState(createInitialState(), true)
  storage = fakeStorage()
  useDiagramStorage(storage)
  useUi.setState({ presenting: null, flowId: null, stepId: null, recording: false, toasts: [] })
  // The lake hangs from a block of the system's overview, so it is a diagram a removal can take.
  const top = stored('top', 'Lake overview', [node('svc1', 'service')], { systemId: 'sys' })
  const lake = stored('lake', 'Lake', [], { systemId: 'sys', model: withFlow(), viewport: { x: 100, y: 50, zoom: 0.8 }, savedAt: 1, parent: { diagramId: 'top', blockId: 'svc1' } })
  const detail = stored('detail', 'Ingestion detail', [], {
    systemId: 'sys',
    model: model([node('cache1', 'cache')]),
    savedAt: 2,
    parent: { diagramId: 'lake', blockId: 'svc1' },
  })
  const saved = savedWith([top, lake, detail], { systems: { sys: systemRecord('sys', 'Lake', 'top') }, open: 'lake' })
  saveSaved(saved, storage)
  useDiagrams.setState(createDiagramsState(), true)
  useDiagrams.setState({ id: 'lake', name: 'Lake', viewport: lake.viewport, listing: saved.diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt })) })
})
// Ending a talk leaves the full screen, which needs the page's document.
afterEach(() => vi.unstubAllGlobals())
const inThePage = () => vi.stubGlobal('document', { fullscreenElement: undefined })

/** The lake is removed from another tab while this one is in the detail: nothing saved holds it any more. */
const lakeRemovedElsewhere = () => {
  const saved = loadSaved(storage).saved
  if (!saved) throw new Error('Nothing was saved.')
  // A removal in another tab takes the diagrams beneath with it, so what is left here is a tree that stands.
  saveSaved({ ...saved, open: 'detail', diagrams: saved.diagrams.filter((diagram) => diagram.id === 'detail'), systems: {}, trail: [] }, storage)
}

const setUp = async () => {
  await useDiagram.getState().open(withFlow())
  useUi.getState().setPresenting({ flowId: 'flow', index: 0, away: null })
}
const presenting = () => useUi.getState().presenting
const diagrams = () => useDiagrams.getState()

describe('a presentation that goes into another diagram', () => {
  it('keeps its step and remembers the way back when the diagram a block opens is shown', async () => {
    await setUp()

    expect(await enterDiagram('svc1', 'presenter')).toBe(true)

    expect(diagrams().name).toBe('Ingestion detail')
    expect(diagrams().trail.map((stop) => stop.name)).toEqual(['Lake'])
    expect(presenting()).toMatchObject({ flowId: 'flow', index: 0, away: { flow: 'Nightly load', by: 'presenter' } })
  })

  it('still goes in when the talk itself is updated while the diagram is opening', async () => {
    await useDiagram.getState().open(withFlow())
    present()

    const entering = enterDiagram('svc1', 'presenter')
    // The same talk, carried on in a fresh object while the opening is still under way.
    useUi.getState().setPresenting({ ...useUi.getState().presenting! })

    expect(await entering).toBe(true)
    expect(diagrams().name).toBe('Ingestion detail')
    expect(presenting()).toMatchObject({ away: { flow: 'Nightly load', by: 'presenter' } })
  })

  it('comes back to its own diagram before it moves on to the next step', async () => {
    await setUp()
    useUi.getState().setPresenting({ flowId: 'flow', index: 1, away: null })
    await enterDiagram('svc1', 'presenter')

    await stepPresentation('next')

    expect(diagrams().name).toBe('Lake')
    expect(diagrams().trail).toEqual([])
    expect(presenting()).toEqual({ flowId: 'flow', index: 2, away: null })
  })

  it('comes back before it goes to the step before', async () => {
    await setUp()
    useUi.getState().setPresenting({ flowId: 'flow', index: 1, away: null })
    await enterDiagram('svc1', 'presenter')

    await stepPresentation('back')

    expect(diagrams().name).toBe('Lake')
    expect(presenting()).toEqual({ flowId: 'flow', index: 0, away: null })
  })

  it('stays where it is when asked for the step it is already on', async () => {
    await setUp()
    await enterDiagram('svc1', 'presenter')

    await goToStep(0)

    expect(diagrams().name).toBe('Ingestion detail')
    expect(presenting()?.away?.by).toBe('presenter')
  })

  it('leaves the other diagram for the step it is on when the presenter asks', async () => {
    await setUp()
    await enterDiagram('svc1', 'presenter')

    await leaveDiagram()

    expect(diagrams().name).toBe('Lake')
    expect(presenting()).toEqual({ flowId: 'flow', index: 0, away: null })
  })

  it('does not go into a diagram again by itself once the presenter has brought the talk back from it', async () => {
    await setUp()
    // The step on show is marked to go in by itself, and the presenter is in the diagram its block opens.
    useDiagram.getState().updateStep('flow', 's1', { into: true })
    await enterDiagram('svc1', 'presenter')

    await leaveDiagram()

    expect(diagrams().name).toBe('Lake')
    // The step is still marked to go in, but it does not while the presentation stays on it.
    expect(useDiagram.getState().model.flows?.[0]?.steps[0]?.into).toBe(true)
    expect(presenting()).toEqual({ flowId: 'flow', index: 0, away: null, stayed: 0 })
    // Leaving the step and coming back to it lifts that.
    await stepPresentation('next')
    await stepPresentation('back')
    expect(presenting()).toEqual({ flowId: 'flow', index: 0, away: null })
  })

  it('ends the talk, rather than claiming a diagram that is gone, when the presenter asks to come back and its own diagram was removed elsewhere', async () => {
    await setUp()
    await enterDiagram('svc1', 'presenter')
    lakeRemovedElsewhere()
    inThePage()

    await leaveDiagram()

    expect(diagrams().name).toBe('Ingestion detail')
    expect(presenting()).toBeNull()
    expect(useUi.getState().toasts.at(-1)?.message).toBe('The diagram "Lake" is no longer kept in this browser.')
  })

  it('ends the talk the same way when the presenter moves on from there', async () => {
    await setUp()
    await enterDiagram('svc1', 'presenter')
    lakeRemovedElsewhere()
    inThePage()

    await stepPresentation('next')

    expect(diagrams().name).toBe('Ingestion detail')
    expect(presenting()).toBeNull()
  })

  it('goes nowhere when the block opens no diagram that is kept here', async () => {
    await setUp()

    expect(await enterDiagram('db1', 'presenter')).toBe(false)

    expect(diagrams().name).toBe('Lake')
    expect(presenting()).toEqual({ flowId: 'flow', index: 0, away: null })
  })

  it('does nothing when nothing is being presented', async () => {
    await useDiagram.getState().open(withFlow())

    expect(await enterDiagram('svc1', 'presenter')).toBe(false)

    expect(diagrams().name).toBe('Lake')
  })
})

describe('the marker of a block that opens another diagram', () => {
  it('opens the diagram when clicked', async () => {
    await useDiagram.getState().open(withFlow())

    openFromMarker('svc1')
    await settled()

    expect(diagrams().name).toBe('Ingestion detail')
    expect(presenting()).toBeNull()
  })

  it('takes the presentation into the diagram while one is given', async () => {
    await setUp()

    openFromMarker('svc1')
    await settled()

    expect(diagrams().name).toBe('Ingestion detail')
    expect(presenting()?.away?.by).toBe('presenter')
  })

  async function recordInsideDetail() {
    await useDiagram.getState().open(withFlow())
    useUi.setState({ flowId: 'flow', recording: true, recordingContext: null })
    openFromMarker('svc1')
    await settled()
    expect(diagrams().id).toBe('detail')
  }

  const recordedSteps = () => loadSaved(storage).saved?.diagrams.find((d) => d.id === 'lake')?.model.flows?.[0]?.steps ?? []

  function refuseSaves(landing?: string) {
    const write = storage.setItem
    storage.setItem = (key, value) => {
      if (key === STORAGE_KEY && (!landing || JSON.parse(value).open === landing)) throw new Error('Storage is full')
      write(key, value)
    }
    return () => { storage.setItem = write }
  }

  it('keeps selection, listing and recording in place when the home diagram cannot be saved, then retries once', async () => {
    await recordInsideDetail()
    const { stepId, recordingContext } = useUi.getState()
    const { listing } = diagrams()
    const before = recordedSteps()
    const retry = refuseSaves()
    recordBlock('cache1')
    expect(useUi.getState().stepId).toBe(stepId)
    expect(recordDraftStep('flow', { type: 'note', caption: 'Try again.' })).toBeNull()
    expect(diagrams().listing).toBe(listing)
    expect(recordedSteps()).toEqual(before)
    const error = useUi.getState().toasts.at(-1)
    expect(error?.tone).toBe('error')
    expect(error?.message).toContain('Lake')
    expect(error?.action).toBeUndefined()

    retry()
    recordBlock('cache1')
    expect(recordedSteps()).toHaveLength(before.length + 1)
    expect(useUi.getState().stepId).toBe(recordedSteps().at(-1)?.id)

    const resume = refuseSaves()
    recordBlock('cache1', true)
    expect(useUi.getState().stepId).toBe(recordedSteps().at(-1)?.id)
    await recordBackUp()
    expect(diagrams().id).toBe('detail')
    expect(useUi.getState().recordingContext).toBe(recordingContext)
    expect(recordedSteps().at(-1)?.out).toBeUndefined()

    resume()
    await recordBackUp()
    expect(diagrams().id).toBe('lake')
    expect(recordedSteps().at(-1)?.out).toBe(true)
  })

  it('keeps the recording in the child when a stale tab refuses a home edit or navigation', async () => {
    await recordInsideDetail()
    const { stepId, recordingContext } = useUi.getState()
    const before = recordedSteps()
    markStale('Ingestion detail', false)
    try {
      recordBlock('cache1')
      await recordBackUp()
      expect(diagrams().id).toBe('detail')
      expect(useUi.getState().stepId).toBe(stepId)
      expect(useUi.getState().recordingContext).toBe(recordingContext)
      expect(recordedSteps()).toEqual(before)
    } finally {
      resetForTests()
      useUi.setState({ staleTab: null })
    }
  })

  it.each(['Stop', 'Back up'])('%s ends recording if another tab removed the home diagram', async (action) => {
    await recordInsideDetail()
    lakeRemovedElsewhere()
    if (action === 'Stop') await stopRecording()
    else await recordBackUp()
    expect(diagrams().id).toBe('detail')
    expect(useUi.getState()).toMatchObject({ recording: false, recordingContext: null, stepId: null })
  })

  it('keeps recording if Stop cannot save the return to the home diagram', async () => {
    await recordInsideDetail()
    const retry = refuseSaves('lake')
    await stopRecording()
    expect(diagrams().id).toBe('detail')
    expect(useUi.getState().recordingContext?.homeId).toBe('lake')
    retry()
    await stopRecording()
    expect(diagrams().id).toBe('lake')
    expect(useUi.getState().recording).toBe(false)
  })

  it('enters the child diagram when a marker is clicked while recording, records steps into it, and backs up with out: true', async () => {
    await useDiagram.getState().open(withFlow())
    useUi.setState({ flowId: 'flow', recording: true, recordingContext: null })

    openFromMarker('svc1')
    await settled()

    // Clicking the marker writes the `into` step in Lake and opens Ingestion detail while keeping recording on.
    expect(diagrams().name).toBe('Ingestion detail')
    expect(useUi.getState().recording).toBe(true)
    expect(useUi.getState().recordingContext?.stack).toEqual([{ diagramId: 'detail', diagramName: 'Ingestion detail', blockId: 'svc1' }])

    // Clicking a block inside Ingestion detail writes a step scoped to `detail` on the home scenario.
    recordBlock('cache1')
    const duringVisit = loadSaved(storage).saved?.diagrams.find((d) => d.id === 'lake')?.model.flows?.[0]?.steps
    expect(duringVisit?.at(-2)).toMatchObject({ type: 'process', caption: 'Inside svc1.', nodes: ['svc1'], into: true })
    expect(duringVisit?.at(-1)).toMatchObject({ diagram: 'detail', nodes: ['cache1'] })

    // Backing up marks the leaving step with `out: true` and returns to Lake still recording.
    await recordBackUp()
    expect(diagrams().name).toBe('Lake')
    expect(useUi.getState().recording).toBe(true)
    expect(useUi.getState().recordingContext).toBeNull()
    expect(useDiagram.getState().model.flows?.[0]?.steps.at(-1)).toMatchObject({ diagram: 'detail', nodes: ['cache1'], out: true })

    await stopRecording()
    expect(useUi.getState().recording).toBe(false)
  })

  it('a marker that leads back up the way records the leaving, not a step that goes into', async () => {
    await useDiagram.getState().open(withFlow())
    useUi.setState({ flowId: 'flow', recording: true, recordingContext: null })

    openFromMarker('svc1')
    await settled()
    expect(useUi.getState().recordingContext?.stack).toEqual([{ diagramId: 'detail', diagramName: 'Ingestion detail', blockId: 'svc1' }])

    recordBlock('cache1')
    // A stand-in in Ingestion detail opens Lake again, the way the Orders example's stand-ins do.
    useDiagram.setState({ model: model([{ ...node('back1', 'service'), opens: 'lake' }], [], [], [{ id: 'core', version: '1.0.0' }]) })
    openFromMarker('back1')
    await settled()

    // Back up the way it came, still recording, and no visit to Lake pushed on the scenario.
    expect(diagrams().name).toBe('Lake')
    expect(useUi.getState().recording).toBe(true)
    expect(useUi.getState().recordingContext).toBeNull()
    const steps = useDiagram.getState().model.flows?.[0]?.steps ?? []
    expect(steps).toHaveLength(5)
    expect(steps.at(-1)).toMatchObject({ diagram: 'detail', nodes: ['cache1'], out: true })
    expect(steps.filter((step) => step.nodes?.includes('back1'))).toHaveLength(0)

    await stopRecording()
  })

  it('a marker that opens the scenario’s own diagram from deeper inside brings the recording all the way back', async () => {
    await useDiagram.getState().open(withFlow())
    useUi.setState({ flowId: 'flow', recording: true, recordingContext: null })

    openFromMarker('svc1')
    await settled()
    expect(diagrams().id).toBe('detail')

    // Ingestion detail opens a second level, kept in this browser; there a stand-in opens Lake again.
    useDiagram.setState({ model: model([{ ...node('cache1', 'cache'), opens: 'detail2' }], [], [], [{ id: 'core', version: '1.0.0' }]) })
    const saved = loadSaved(storage).saved
    if (!saved) throw new Error('Nothing was saved.')
    saveSaved(
      {
        ...saved,
        diagrams: [
          ...saved.diagrams,
          {
            id: 'detail2',
            name: 'Ingestion deep',
            model: model([node('deep1', 'queue'), { ...node('back1', 'service'), opens: 'lake' }], [], [], [{ id: 'core', version: '1.0.0' }]),
            viewport: DEFAULT_VIEWPORT,
            savedAt: 3,
            systemId: 'sys',
            parent: { diagramId: 'detail', blockId: 'cache1' },
          },
        ],
      },
      storage,
    )
    useDiagrams.setState({ listing: loadSaved(storage).saved?.diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt })) ?? [] })

    recordBlock('cache1')
    const stepId = useUi.getState().stepId
    const before = recordedSteps()
    // Allow all earlier writes. Refuse only the landing after the marker was clicked.
    const retry = refuseSaves('detail2')
    openFromMarker('cache1')
    await settled()
    expect(diagrams().id).toBe('detail')
    expect(recordedSteps()).toEqual(before)
    expect(useUi.getState().stepId).toBe(stepId)
    retry()
    openFromMarker('cache1')
    await settled()
    expect(diagrams().id).toBe('detail2')
    recordBlock('deep1')

    openFromMarker('back1')
    await settled()

    // All the way back to Lake, still recording, and the leaving of Ingestion deep marked on its own step.
    expect(diagrams().id).toBe('lake')
    expect(useUi.getState().recording).toBe(true)
    expect(useUi.getState().recordingContext).toBeNull()
    const steps = useDiagram.getState().model.flows?.[0]?.steps ?? []
    expect(steps).toHaveLength(7)
    expect(steps.at(-1)).toMatchObject({ diagram: 'detail2', nodes: ['deep1'], out: true })
    expect(steps.filter((step) => step.nodes?.includes('back1'))).toHaveLength(0)

    await stopRecording()
  })

  it('removing the diagram a recording lives in ends the recording', async () => {
    await useDiagram.getState().open(withFlow())
    useUi.setState({ flowId: 'flow', recording: true, recordingContext: null })

    openFromMarker('svc1')
    await settled()
    expect(useUi.getState().recording).toBe(true)

    await useDiagrams.getState().remove('lake')

    expect(useUi.getState().recording).toBe(false)
    expect(useUi.getState().recordingContext).toBeNull()
  })

  it('a marker whose diagram is not kept here records nothing', async () => {
    await useDiagram.getState().open(withFlow())
    useUi.setState({ flowId: 'flow', recording: true, recordingContext: null })
    useDiagram.setState({
      model: { ...withFlow(), nodes: [...withFlow().nodes, { ...node('gone1', 'service'), opens: 'nothere' }] },
    })

    openFromMarker('gone1')
    await settled()

    expect(useUi.getState().recordingContext).toBeNull()
    expect(useDiagram.getState().model.flows?.[0]?.steps).toHaveLength(3)
    expect(diagrams().name).toBe('Lake')

    await stopRecording()
  })

  it('a step drafted in the Flows tab while recording inside a child goes to the scenario at home', async () => {
    await useDiagram.getState().open(withFlow())
    useUi.setState({ flowId: 'flow', recording: true, recordingContext: null })

    openFromMarker('svc1')
    await settled()
    expect(diagrams().name).toBe('Ingestion detail')

    const id = recordDraftStep('flow', { type: 'note', caption: 'Drafted while away.' })
    expect(id).not.toBeNull()

    // The scenario at home took the step; the diagram on screen keeps its own model, with no flows.
    const stored = loadSaved(storage).saved?.diagrams.find((d) => d.id === 'lake')?.model.flows?.[0]?.steps
    expect(stored?.at(-1)).toMatchObject({ type: 'note', caption: 'Drafted while away.' })
    expect(useDiagram.getState().model.flows).toBeUndefined()

    await stopRecording()
  })

  it('brings the talk back when, in a diagram it has gone into, the marker opens a diagram on the way back', async () => {
    await detailOpeningOthers()
    await setUp()
    useDiagram.getState().updateStep('flow', 's1', { into: true })
    await enterDiagram('svc1', 'step')
    expect(diagrams().name).toBe('Ingestion detail')

    openFromMarker('cache1')
    await settled()

    expect(diagrams().name).toBe('Lake')
    expect(diagrams().trail).toEqual([])
    // The presenter brought the talk back from a step that goes in by itself, so it does not go in again.
    expect(presenting()).toEqual({ flowId: 'flow', index: 0, away: null, stayed: 0 })
  })

  it('ends the talk, rather than staying in it, when the marker on the way back opens a diagram that was removed elsewhere', async () => {
    await detailOpeningOthers()
    await setUp()
    await enterDiagram('svc1', 'step')
    lakeRemovedElsewhere()
    inThePage()

    openFromMarker('cache1')
    await settled()

    expect(diagrams().name).toBe('Ingestion detail')
    expect(presenting()).toBeNull()
    expect(useUi.getState().toasts.at(-1)?.message).toBe('The diagram "Lake" is no longer kept in this browser.')
  })

  it('goes nowhere when that marker opens a diagram further on, and says nothing: no message is on show during a talk', async () => {
    await detailOpeningOthers()
    await setUp()
    await enterDiagram('svc1', 'step')

    openFromMarker('spare')
    await settled()

    expect(diagrams().name).toBe('Ingestion detail')
    expect(presenting()?.away?.by).toBe('step')
    // The caption bar already says how a diagram is left: "← back · Esc to leave".
    expect(useUi.getState().toasts).toEqual([])
  })
})

/** In the detail, a stand-in opens the lake it came from, and another block a diagram that is kept but further on. */
async function detailOpeningOthers(): Promise<void> {
  const saved = loadSaved(storage).saved
  if (!saved) throw new Error('Nothing was saved.')
  const modelWithLinks = model([{ ...node('cache1', 'cache'), opens: 'lake' }, { ...node('spare', 'cache'), opens: 'elsewhere' }])
  saveSaved({ ...saved, diagrams: [...saved.diagrams.map((diagram) => (diagram.id === 'detail' ? { ...diagram, model: modelWithLinks } : diagram)), { id: 'elsewhere', name: 'Elsewhere', model: model([]), viewport: DEFAULT_VIEWPORT, savedAt: 3, systemId: '', parent: null }] }, storage)
}

describe('the O key', () => {
  it('opens the diagram the one selected block opens, and says so only when it did', async () => {
    await useDiagram.getState().open(withFlow())
    useUi.getState().select({ nodes: ['svc1'] })

    expect(openSelected()).toBe(true)
    await settled()
    expect(diagrams().name).toBe('Ingestion detail')

    // Nothing selected, a block with no marker, or several: nothing is opened, and the key is left to do what it otherwise would.
    expect(openSelected()).toBe(false)
    useUi.getState().select({ nodes: ['cache1'] })
    expect(openSelected()).toBe(false)
    await diagrams().back()
    useUi.getState().select({ nodes: ['svc1', 'db1'] })
    expect(openSelected()).toBe(false)
  })
})

describe('the Space key with a block selected', () => {
  it('shows the peek of the diagram the one selected block opens, and says so only when it did', async () => {
    await useDiagram.getState().open(withFlow())
    useUi.getState().select({ nodes: ['svc1'] })

    expect(peekSelected()).toBe(true)
    expect(useUi.getState().peekBlock).toBe('svc1')
    // The peek is not the open: the lake is still the diagram on screen.
    expect(diagrams().name).toBe('Lake')

    // Nothing selected, a block with no marker, or several: nothing shows, and the key is left to the pan.
    useUi.setState({ peekBlock: null })
    useUi.getState().select({})
    expect(peekSelected()).toBe(false)
    useUi.getState().select({ nodes: ['db1'] })
    expect(peekSelected()).toBe(false)
    useUi.getState().select({ nodes: ['svc1', 'db1'] })
    expect(peekSelected()).toBe(false)
  })
})

describe('what the audience reads while another diagram is on screen', () => {
  it('is the caption of the step, with the whole diagram shown and nothing picked out', async () => {
    await setUp()
    await enterDiagram('svc1', 'presenter')

    const stage = stageWhileAway(presenting()!)

    expect(stage?.flow.name).toBe('Nightly load')
    expect(stage?.frame).toMatchObject({ index: 0, whole: true, caption: 'The collector gathers the files.', into: null })
    expect(stage?.frame.lit.size).toBe(0)
    // A place past either end is that end.
    expect(stageWhileAway({ flowId: 'flow', index: 99, away: presenting()!.away! })?.index).toBe(3)
    expect(stageWhileAway({ flowId: 'flow', index: -5, away: presenting()!.away! })?.index).toBe(0)
  })

  it('is nothing when the presentation is in its own diagram', () => {
    expect(stageWhileAway({ flowId: 'flow', index: 0, away: null })).toBeNull()
  })
})

describe('the step on show', () => {
  it('goes into another diagram only through a block that opens one kept here', async () => {
    // The collector opens a diagram that is kept; the store one that is not.
    const base = withFlow()
    const linked = {
      ...base,
      nodes: base.nodes.map((block) => (block.id === 'db1' ? { ...block, opens: 'gone' } : block)),
      flows: [{ id: 'flow', name: 'Nightly load', steps: [{ ...steps[0]!, into: true }, { ...steps[1]!, into: true }] }],
    }
    await useDiagram.getState().open(linked)
    const view = { flowId: 'flow', stepId: null, presenting: { flowId: 'flow', index: 0, away: null } }
    const kept = new Set(['lake', 'detail'])

    expect(stageOf(linked, view, kept)?.frame.into).toBe('svc1')
    expect(stageOf(linked, { ...view, presenting: { flowId: 'flow', index: 1, away: null } }, kept)?.frame.into).toBeNull()
    // The diagram the collector opens is removed meanwhile: that step stays too.
    expect(stageOf(linked, view, new Set(['lake']))?.frame.into).toBeNull()
  })
})

/** Lets what was asked for finish before the next line. */
const settled = () => new Promise<void>((done) => setTimeout(done, 0))

describe('the scenario open in the Flows tab', () => {
  // The tab shows the scenario named, and the first one when none is named or the one named is gone. So the canvas and the recording work on that one too.
  const later: Flow = { id: 'later', name: 'A second scenario', steps: [{ id: 't1', type: 'process', caption: 'Something else.', nodes: ['db1'] }] }
  const two = () => ({ ...withFlow(), flows: [...(withFlow().flows ?? []), later] })
  const view = (flowId: string | null, stepId: string | null) => ({ flowId, stepId, presenting: null })
  const kept = new Set(['lake', 'detail'])

  it('is the one the tab shows when none is named, so that a step chosen in it is shown on the canvas', async () => {
    const drawn = two()
    await useDiagram.getState().open(drawn)

    expect(stageOf(drawn, view(null, 's2'), kept)).toMatchObject({ flow: { id: 'flow' }, index: 1 })
    // A step of another scenario is not one of the first, so nothing is shown for it.
    expect(stageOf(drawn, view(null, 't1'), kept)).toBeNull()
  })

  it('is the first one when the one named is gone, as the tab shows that one', async () => {
    const drawn = two()
    await useDiagram.getState().open(drawn)

    expect(stageOf(drawn, view('gone', 's1'), kept)).toMatchObject({ flow: { id: 'flow' }, index: 0 })
    // Named and still there, it is the one worked on.
    expect(stageOf(drawn, view('later', 't1'), kept)).toMatchObject({ flow: { id: 'later' }, index: 0 })
  })

  it('takes the steps made by clicking blocks while none is named', async () => {
    await useDiagram.getState().open(two())
    useUi.setState({ flowId: null, stepId: null, recording: true })

    recordBlock('svc1')

    expect(useDiagram.getState().model.flows?.map((flow) => flow.steps.length)).toEqual([4, 1])
    expect(useUi.getState().stepId).toBe('s4')
  })

  it('takes a step that goes into another diagram through its marker, while none is named', async () => {
    await useDiagram.getState().open(two())
    useUi.setState({ flowId: null, stepId: null, recording: true })

    openFromMarker('svc1')
    await settled()

    expect(diagrams().name).toBe('Ingestion detail')
    const home = loadSaved(storage).saved?.diagrams.find((d) => d.id === 'lake')?.model
    expect(home?.flows?.map((flow) => flow.steps.length)).toEqual([4, 1])
    expect(home?.flows?.[0]?.steps.at(-1)).toEqual({ id: 's4', type: 'process', caption: 'Inside svc1.', nodes: ['svc1'], into: true })
    expect(useUi.getState().stepId).toBe('s4')
  })
})

/**
 * A page for a talk to run in, with the focus kept the way a browser keeps it: on the body — an
 * element itself, as the body is — until something takes it, and a control that has left the page
 * cannot take it back. The tests run with no page, so each talk test stands one up.
 */
function aPage() {
  class PageElement {
    isConnected = true
    focusCount = 0
    classList = { add: () => undefined, remove: () => undefined }
    focus(): void {
      // A control out of the page cannot take the focus: the keys stay where they lie.
      if (!this.isConnected) return
      this.focusCount += 1
      page.activeElement = this
    }
    blur(): void {
      page.activeElement = page.body
    }
  }
  const body = new PageElement()
  const opener = new PageElement()
  const drawing = new PageElement()
  const page = {
    documentElement: { style: { setProperty: () => undefined } },
    fullscreenElement: undefined,
    body,
    activeElement: body as unknown,
    querySelector: (selector: string) => (selector === '.app__canvas' ? drawing : null),
  }
  vi.stubGlobal('HTMLElement', PageElement)
  vi.stubGlobal('document', page)
  return { page, body, opener, drawing }
}

describe('a talk and the drawing it came from', () => {
  // Drawing, reviewing and presenting are separate concerns over one drawing (the diagramming review, P1.1):
  // a talk takes the screen, not the work — what was picked and what was open is there when it is over.
  it('keeps the selection and the panels through a talk', async () => {
    vi.stubGlobal('document', { fullscreenElement: undefined, documentElement: {} })
    await useDiagram.getState().open(withFlow())
    useUi.getState().select({ nodes: ['svc1'], edges: [] })
    useUi.setState({ tab: 'flows', panelOpen: true })

    present()
    expect(useUi.getState().presenting).not.toBeNull()
    // The audience is shown the drawing alone: what was picked stays, hidden while the talk is on.
    expect(useUi.getState().selected).toEqual({ nodes: ['svc1'], edges: [] })

    await stopPresenting()
    expect(useUi.getState().presenting).toBeNull()
    expect(useUi.getState().selected).toEqual({ nodes: ['svc1'], edges: [] })
    expect([useUi.getState().tab, useUi.getState().panelOpen]).toEqual(['flows', true])
    vi.unstubAllGlobals()
  })

  it('restores the way the talk began, not the tree\'s way to its diagram', async () => {
    vi.stubGlobal('document', { fullscreenElement: undefined, documentElement: {} })
    await useDiagram.getState().open(withFlow())
    const wayIn = [{ diagram: 'way-in', name: 'Way in', block: null }]
    useDiagrams.setState({ trail: wayIn })
    present()
    await enterDiagram('svc1', 'presenter')
    expect(diagrams().id).toBe('detail')

    await stopPresenting()

    expect(diagrams().id).toBe('lake')
    expect(diagrams().trail).toEqual(wayIn)
    vi.unstubAllGlobals()
  })

  it('restores the way the talk began when it ends back on its own diagram', async () => {
    vi.stubGlobal('document', { fullscreenElement: undefined, documentElement: {} })
    await useDiagram.getState().open(withFlow())
    const wayIn = [{ diagram: 'way-in', name: 'Way in', block: null }]
    useDiagrams.setState({ trail: wayIn })
    present()
    await enterDiagram('svc1', 'presenter')
    await leaveDiagram()
    expect(diagrams().id).toBe('lake')
    // A step move that reopened the home diagram left the tree's way to it behind.
    useDiagrams.setState({ trail: [] })

    await stopPresenting()

    expect(diagrams().id).toBe('lake')
    expect(diagrams().trail).toEqual(wayIn)
    vi.unstubAllGlobals()
  })

  it('puts focus back on the button that began the talk when it ends', async () => {
    await useDiagram.getState().open(withFlow())
    // The keyboard persona holds the talk to the standard the Library's dialog keeps: its opener
    // has the focus back when it is over.
    const { page, body, opener } = aPage()
    opener.focus()
    expect(page.activeElement === opener).toBe(true)

    present()
    // The blur stands where a talk leaves the keys — off the control that began it. It is what
    // makes the last assertion falsifiable: with the keys still on the opener, an unfixed page
    // would pass it too.
    opener.blur()
    expect(page.activeElement === body).toBe(true)

    await stopPresenting()
    // The comparisons are by identity, with the words beside them: the stand-ins are HTMLElements
    // to the code under test, and the assertion printer would read them as markup.
    expect(page.activeElement === opener, 'the talk is over, and the control that began it has the focus back').toBe(true)
  })

  it('gives the keys back only once the diagram the talk left is on screen again', async () => {
    await useDiagram.getState().open(withFlow())
    const { page, body, opener, drawing } = aPage()
    opener.focus()
    present()
    // The talk began from the bar, which the page takes away while it is on.
    opener.isConnected = false
    opener.blur()
    await enterDiagram('svc1', 'presenter')
    expect(diagrams().id).toBe('detail')

    const stopping = stopPresenting()
    // Still in the child: the landing has not put the diagram back, so nothing takes the keys yet.
    expect(page.activeElement === body).toBe(true)
    await stopping
    expect(diagrams().id).toBe('lake')
    expect(page.activeElement === drawing, 'the drawing is on screen again, and has the keys').toBe(true)
  })

  it('hands the keys to the drawing when the control that began the talk is gone from the page', async () => {
    await useDiagram.getState().open(withFlow())
    // The bar and the panels stand down while a talk is on, so the control that began it is
    // usually out of the page by the time it ends — and a control out of the page cannot take the
    // focus, so the keys would be left on the body. The drawing is the surface a talk leaves
    // standing, so it takes the keys, the way it takes them when the quick-add box is put away.
    const { page, opener, drawing } = aPage()
    opener.focus()
    expect(page.activeElement === opener).toBe(true)

    present()
    // The screen taken, the bar goes with it: the control that began the talk is no longer in the page.
    opener.isConnected = false
    opener.blur()

    await stopPresenting()
    expect(page.activeElement === drawing, 'the opener is gone from the page, and the drawing has the keys').toBe(true)
  })

  it('a talk begun by a link takes no opener: ending it leaves the keys where they lie', async () => {
    await useDiagram.getState().open(withFlow())
    // Page load finds the keys on the body — an element, as in a browser — and nothing was pressed
    // to come back to. Had the talk taken the body for its opener, ending it would focus the body
    // over again; the count says nothing on the page was given the keys a second time.
    const { page, body } = aPage()
    expect(page.activeElement === body).toBe(true)

    presentFromLink()
    await stopPresenting()

    expect(page.activeElement === body, 'the keys are where the page loaded them').toBe(true)
    expect(body.focusCount, 'nothing on the page was given the focus again').toBe(0)
  })

  it('counts the questions while the review is put away', async () => {
    // A drawing with something to ask about, with the review panel put away.
    await useDiagram.getState().open(model([node('db1', 'database')]))
    useUi.setState({ panelOpen: false, tab: 'review' })

    expect(useDiagram.getState().findings.length).toBeGreaterThan(0)
    // A change to the drawing is asked about at once, whether or not the review is on show.
    useDiagram.getState().updateBlock('db1', { notes: 'Reads and writes.' })
    expect(useDiagram.getState().findings.length).toBeGreaterThan(0)
  })
})

describe('opening a block from search or Appears in', () => {
  it('waits for another diagram to open before selecting the block and queuing focus', async () => {
    await useDiagram.getState().open(withFlow())

    await openSearchHit({ diagramId: 'detail', blockId: 'cache1' })

    expect(diagrams().id).toBe('detail')
    expect(useUi.getState().selected).toEqual({ nodes: ['cache1'], edges: [] })
    expect(useUi.getState().focusRequest).toEqual({ diagramId: 'detail', blockId: 'cache1' })
  })

  it('never opens the search dialog while presenting or leaves it open when a talk ends', async () => {
    vi.stubGlobal('document', { fullscreenElement: undefined, documentElement: {} })
    await useDiagram.getState().open(withFlow())
    useUi.getState().setSearchOpen(true)
    expect(useUi.getState().searchOpen).toBe(true)

    present()
    expect(useUi.getState().searchOpen).toBe(false)

    useUi.getState().setSearchOpen(true)
    expect(useUi.getState().searchOpen).toBe(false)

    await stopPresenting()
    expect(useUi.getState().searchOpen).toBe(false)
  })
})

describe('multi-level steps during preview and presentation', () => {
  it('resolves child-diagram steps without lighting matching ids on the home diagram', async () => {
    const child = {
      id: 'detail',
      name: 'Detail',
      model: model([node('db1', 'database'), node('svc', 'service')], [edge('svc', 'db1')]),
      viewport: DEFAULT_VIEWPORT,
      savedAt: 2,
      systemId: 'sys',
      parent: { diagramId: 'lake', blockId: 'svc1' },
    }
    const homeModel: ReturnType<typeof model> = {
      ...model([{ ...node('svc1', 'service'), opens: 'detail' }, node('db1', 'database')]),
      flows: [
        {
          id: 'flow',
          name: 'Across',
          steps: [
            { id: 's1', type: 'process', caption: 'Go inside.', nodes: ['svc1'], into: true },
            { id: 's2', type: 'process', caption: 'In detail db.', diagram: 'detail', nodes: ['db1'] },
            { id: 's3', type: 'message', caption: 'Call detail db.', diagram: 'detail', edge: 'svc->db1' },
            { id: 's4', type: 'process', caption: 'Back home.', nodes: ['db1'] },
          ],
        },
      ],
    }
    const home = { id: 'lake', name: 'Lake', model: homeModel, viewport: DEFAULT_VIEWPORT, savedAt: 1, systemId: 'sys', parent: null }
    saveSaved(savedWith([home, child], { systems: { sys: systemRecord('sys', 'Lake', 'lake') }, open: 'lake' }), storage)
    await useDiagram.getState().open(homeModel)
    useDiagrams.getState().adopt({ id: 'lake', name: 'Lake', viewport: null, listing: [{ id: 'lake', name: 'Lake', savedAt: 1 }, { id: 'detail', name: 'Detail', savedAt: 2 }] })

    const kept = new Set(['lake', 'detail'])
    const map = new Map([
      ['lake', homeModel],
      ['detail', child.model],
    ])
    // Previewing a child step while viewing home must not light homonymous "db1" on home.
    const onHome = stageOf(homeModel, { flowId: 'flow', stepId: 's2', presenting: null }, kept, { openId: 'lake', diagrams: map })
    expect(onHome?.frame.lit.size).toBe(0)
    expect(onHome?.frame.whole).toBe(true)

    // Presenting stays inside the child across s2 and s3, lights its blocks/edge, then returns home on s4.
    useUi.setState({ presenting: { flowId: 'flow', index: 0, away: null } })
    await enterDiagram('svc1', 'step')
    expect(diagrams().id).toBe('detail')

    await stepPresentation('next')
    expect(diagrams().id).toBe('detail')
    expect(presenting()?.index).toBe(1)
    const inChild = stageOf(child.model, { flowId: null, stepId: null, presenting: presenting() }, kept, { openId: 'detail', diagrams: map })
    expect(inChild?.frame.lit).toEqual(new Set(['db1']))

    await stepPresentation('next')
    expect(diagrams().id).toBe('detail')
    expect(presenting()?.index).toBe(2)

    await stepPresentation('next')
    expect(diagrams().id).toBe('lake')
    expect(presenting()).toEqual({ flowId: 'flow', index: 3, away: null })
  })
})

describe('returning from a scenario', () => {
  it('restores the starting diagram, selected block and Flows preview when stopped inside a child', async () => {
    inThePage()
    await useDiagram.getState().open(withFlow())
    useUi.setState({ tab: 'flows', flowId: 'flow', stepId: 's2', selected: { nodes: ['db1'], edges: [] } })
    presentFromLink()
    await enterDiagram('svc1', 'step')
    expect(diagrams().id).toBe('detail')
    await stopPresenting()
    expect(diagrams().id).toBe('lake')
    expect(useUi.getState()).toMatchObject({ presenting: null, tab: 'flows', flowId: 'flow', stepId: 's2', selected: { nodes: ['db1'] } })
    expect(loadSaved(storage).saved?.systems.sys?.lastOpenedDiagramId).toBe('lake')
  })

  it('cancels a pending presentation move when Escape wins', async () => {
    inThePage()
    await useDiagram.getState().open(withFlow())
    presentFromLink()
    const entering = enterDiagram('svc1', 'step')
    await stopPresenting()
    await entering
    expect(diagrams().id).toBe('lake')
  })
})
