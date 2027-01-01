import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { edge, model, node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import type { Flow } from '../model/types.ts'
import { saveSaved } from '../io/storage.ts'
import type { StorageLike } from '../io/storage.ts'
import { goToStep, present, presentFlow, stepPresentation, useStage } from './playback.ts'
import { setAutoPlaying, toggleAutoPlay, useAutoPlay } from './autoPlay.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from './diagrams.ts'
import { createInitialState, useDiagram } from './store.ts'
import type { Away } from './uiPresentation.ts'
import { useUi } from './ui.ts'

// Run the hook's subscriptions on a single server render and keep their unmount callbacks (as usePresentationCamera.test.tsx does).
const cleanups = vi.hoisted(() => [] as Array<() => void>)
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useEffect(effect: () => void | (() => void)) {
    const cleanup = effect()
    if (cleanup) cleanups.push(cleanup)
  },
}))
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

/* Play and pause: whether the talk advances by itself. The timer that does the advancing is useAutoPlay's, below. */

/** A talk of two steps: the customer orders, then the API saves the order. */
const ORDER: Flow = {
  id: 'f1',
  name: 'Save an order',
  steps: [
    { id: 's1', type: 'process', caption: 'The customer places an order.', nodes: ['svc'] },
    { id: 's2', type: 'message', caption: 'The API saves the order in the database.', edge: 'svc->db' },
  ],
}

/** Puts the order system on the diagram and clears the screen state, as before a talk begins. */
function scene(): void {
  useDiagram.setState(createInitialState(), true)
  useDiagram.setState({ model: { ...model([node('svc', 'service'), node('db', 'database')], [edge('svc', 'db')]), flows: [ORDER] } })
  useUi.setState(useUi.getInitialState(), true)
}

beforeEach(scene)

describe('playing', () => {
  it('Play sets playing on the talk; Play again clears it', () => {
    useUi.setState({ presenting: { flowId: 'f1', index: 0, away: null } })
    toggleAutoPlay()
    expect(useUi.getState().presenting).toMatchObject({ playing: true })
    toggleAutoPlay()
    expect(useUi.getState().presenting).toMatchObject({ playing: false })
  })

  it('Play at the end starts again from the first step, playing', async () => {
    useUi.setState({ presenting: { flowId: 'f1', index: 2, generation: 1, away: null } })
    toggleAutoPlay()
    // The talk plays once the first step is on screen, not on the end itself.
    await vi.waitFor(() => expect(useUi.getState().presenting).toMatchObject({ index: 0, playing: true }))
  })

  it('a manual step pauses the talk', async () => {
    useUi.setState({ presenting: { flowId: 'f1', index: 0, away: null, playing: true } })
    await stepPresentation('next')
    expect(useUi.getState().presenting).toMatchObject({ index: 1, playing: false })
  })

  it("the talk's own step keeps playing", async () => {
    useUi.setState({ presenting: { flowId: 'f1', index: 0, away: null, playing: true } })
    await stepPresentation('next', { keepPlaying: true })
    expect(useUi.getState().presenting).toMatchObject({ index: 1, playing: true })
  })

  it('a talk starts paused', () => {
    present('f1')
    expect(useUi.getState().presenting?.playing).toBeUndefined()
  })

  it('a Pause pressed while the talk’s own step leaves a diagram stays paused', async () => {
    useUi.setState({ presenting: { flowId: 'f1', index: 0, generation: 1, away: { homeId: 'sys', steps: ORDER.steps, flow: ORDER.name, by: 'step' }, playing: true } })
    const moving = stepPresentation('next', { keepPlaying: true })
    // The reader presses Pause while the way back to the talk's own diagram is being read.
    setAutoPlaying(false)
    await moving
    expect(useUi.getState().presenting).toMatchObject({ index: 1, playing: false })
  })

  it('pausing a talk that is not on leaves nothing changed', () => {
    setAutoPlaying(false)
    expect(useUi.getState().presenting).toBeNull()
  })
})

/** Renders the hook once more, as a re-render would: the effects whose step changed are cleaned up first. */
function rerender(): void {
  for (const cleanup of cleanups.splice(0)) cleanup()
  function Auto() {
    useAutoPlay(useStage())
    return null
  }
  renderToStaticMarkup(createElement(Auto))
}

type Showing = { playing?: boolean; reduced?: boolean; away?: Away }

/** The page as a browser shows it: visible, with or without less motion. Returns the ways to hide and show the tab again. */
function stubPage(reduced = false) {
  let visibility: DocumentVisibilityState = 'visible'
  const listeners: Record<string, () => void> = {}
  vi.stubGlobal('document', {
    get visibilityState() {
      return visibility
    },
    addEventListener: (type: string, listener: () => void) => {
      listeners[type] = listener
    },
    removeEventListener: () => undefined,
  })
  vi.stubGlobal('window', { matchMedia: () => ({ matches: reduced }) })
  const tell = (now: DocumentVisibilityState) => {
    visibility = now
    listeners.visibilitychange?.()
  }
  return { hidden: () => tell('hidden'), shown: () => tell('visible') }
}

/** Puts a talk on screen with the page as a browser shows it. Returns the ways to hide and show the tab again. */
function show({ playing, reduced, away }: Showing = {}) {
  const tab = stubPage(reduced)
  useUi.setState({ presenting: { flowId: 'f1', index: 0, away: away ?? null, ...(playing ? { playing } : {}) } })
  rerender()
  return tab
}

describe('the timer', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it.each([false, true])('includes the camera in a custom scene duration with reduced motion %s', (reduced) => {
    const drawing = useDiagram.getState()
    const id = drawing.addBrief('f1', false)
    const brief = useDiagram.getState().model.flows!.at(-1)!
    const step = brief.steps[1]!
    drawing.updateStep(id, step.id, { scene: { ...step.scene!, durationMs: 5100 } })
    present(id, undefined, 1)
    stubPage(reduced)
    setAutoPlaying(true)
    rerender()
    vi.advanceTimersByTime(5099)
    expect(useUi.getState().presenting?.index).toBe(1)
    vi.advanceTimersByTime(1)
    expect(useUi.getState().presenting?.index).toBe(2)
  })

  it('plays through to the end and stops', () => {
    show({ playing: true })
    // The first step: the camera's move, then five words.
    vi.advanceTimersByTime(450 + 2000)
    expect(useUi.getState().presenting).toMatchObject({ index: 1, playing: true })
    rerender()
    // The second step: the camera's move, then eight words, which is longer than the dot's run.
    vi.advanceTimersByTime(450 + 3200)
    rerender()
    expect(useUi.getState().presenting).toMatchObject({ index: 2, playing: false })
    vi.advanceTimersByTime(20000)
    expect(useUi.getState().presenting).toMatchObject({ index: 2, playing: false })
  })

  it('does nothing while paused', () => {
    show({})
    vi.advanceTimersByTime(20000)
    rerender()
    expect(useUi.getState().presenting).toMatchObject({ index: 0 })
  })

  it('clears its timer on unmount', () => {
    show({ playing: true })
    for (const cleanup of cleanups.splice(0)) cleanup()
    vi.advanceTimersByTime(20000)
    expect(useUi.getState().presenting).toMatchObject({ index: 0 })
  })

  it('pauses when the tab is hidden, and stays paused when it is shown', () => {
    const tab = show({ playing: true })
    tab.hidden()
    expect(useUi.getState().presenting).toMatchObject({ playing: false })
    tab.shown()
    vi.advanceTimersByTime(20000)
    expect(useUi.getState().presenting).toMatchObject({ index: 0, playing: false })
  })

  it('waits no camera time under reduced motion', () => {
    show({ playing: true, reduced: true })
    vi.advanceTimersByTime(2000)
    expect(useUi.getState().presenting).toMatchObject({ index: 1 })
  })

  it('keeps playing in a diagram the step went into', async () => {
    show({ playing: true, away: { homeId: 'sys', steps: ORDER.steps, flow: ORDER.name, by: 'step' } })
    // Leaving the diagram the talk went into is awaited inside the step, so the timers are advanced with the microtasks between them.
    await vi.advanceTimersByTimeAsync(450 + 2000)
    rerender()
    expect(useUi.getState().presenting).toMatchObject({ index: 1, playing: true })
  })
})

/* A lake whose first step is inside the diagram a block opens, so starting again from that step has a diagram to open first. */

const INGESTION: Flow = {
  id: 'f1',
  name: 'Nightly load',
  steps: [
    { id: 's1', type: 'process', caption: 'The detail cache fills.', diagram: 'detail', nodes: ['cache1'] },
    { id: 's2', type: 'conclusion', caption: 'That is the night.' },
  ],
}

/** A talk whose second step is inside the detail, so that going on from the first has a diagram to open. */
const THROUGH: Flow = {
  id: 'f3',
  name: 'Through the detail',
  steps: [
    { id: 't1', type: 'process', caption: 'The lake gathers the files.', nodes: ['svc1'] },
    { id: 't2', type: 'process', caption: 'The detail cache fills.', diagram: 'detail', nodes: ['cache1'] },
    { id: 't3', type: 'conclusion', caption: 'That is the night.' },
  ],
}
/** A talk of the detail, so that a talk begun there has a step to go on to. */
const CACHE_TALK: Flow = {
  id: 'd1',
  name: 'Cache fill',
  steps: [
    { id: 'c1', type: 'process', caption: 'The cache takes the file.', nodes: ['cache1'] },
    { id: 'c2', type: 'conclusion', caption: 'That is the cache.' },
  ],
}

const lakeModel = () => ({
  ...model([{ ...node('svc1', 'service'), opens: 'detail' }, node('db1', 'database')], [edge('svc1', 'db1')]),
  flows: [INGESTION, THROUGH],
})

function fakeStorage(): StorageLike {
  const entries = new Map<string, string>()
  return {
    getItem: (key) => entries.get(key) ?? null,
    setItem: (key, value) => void entries.set(key, value),
    removeItem: (key) => void entries.delete(key),
  }
}

/** A promise that waits until released. */
function promiseGate() {
  let release!: () => void
  const waiting = new Promise<void>((done) => {
    release = done
  })
  return { waiting, release }
}

/** Saves the lake, the detail a block of it opens, and the overview above both, and opens the lake. Returns the storage they were saved to. */
async function openLake(): Promise<StorageLike> {
  useDiagram.setState(createInitialState(), true)
  const storage = fakeStorage()
  const top = stored('top', 'Lake overview', [node('svc1', 'service')], { systemId: 'sys' })
  const lake = stored('lake', 'Lake', [], { systemId: 'sys', model: lakeModel(), viewport: { x: 100, y: 50, zoom: 0.8 }, savedAt: 1, parent: { diagramId: 'top', blockId: 'svc1' } })
  const detail = stored('detail', 'Ingestion detail', [], { systemId: 'sys', model: { ...model([node('cache1', 'cache')]), flows: [CACHE_TALK] }, savedAt: 2, parent: { diagramId: 'lake', blockId: 'svc1' } })
  const saved = savedWith([top, lake, detail], { systems: { sys: systemRecord('sys', 'Lake', 'top') }, open: 'lake' })
  saveSaved(saved, storage)
  useDiagrams.setState(createDiagramsState(), true)
  useDiagrams.setState({ id: 'lake', name: 'Lake', viewport: lake.viewport, listing: saved.diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt })) })
  useUi.setState(useUi.getInitialState(), true)
  await useDiagram.getState().open(lakeModel())
  return storage
}

describe('Play at the end', () => {
  /** Holds the opening of the first step's diagram until released, as a slow first load of the pack files would. */
  let gate: ReturnType<typeof promiseGate>

  beforeEach(async () => {
    gate = promiseGate()
    useDiagramStorage(await openLake())
    useDiagram.setState({ prepare: () => gate.waiting })
    useUi.setState(useUi.getInitialState(), true)
  })

  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup()
    vi.unstubAllGlobals()
  })

  /** Puts the talk at the end and presses Play. The restart settles once the gate is released. */
  function restartAsked() {
    useUi.setState({ presenting: { flowId: 'f1', index: 2, generation: 99, away: null } })
    const tab = stubPage()
    return { ...tab, restarting: toggleAutoPlay() }
  }

  it('plays once the first step, inside another diagram, is on screen', async () => {
    const { restarting } = restartAsked()
    // While the detail is being opened, the bar draws the end of the flow once more.
    rerender()
    gate.release()
    await restarting
    expect(useUi.getState().presenting).toMatchObject({ index: 0, playing: true })
  })

  it('does not start the talk in a tab hidden while the first step was opening', async () => {
    const { hidden, restarting } = restartAsked()
    hidden()
    gate.release()
    await restarting
    expect(useUi.getState().presenting).toMatchObject({ index: 0 })
    expect(useUi.getState().presenting?.playing).toBeUndefined()
  })

  it('does not start the talk in a tab hidden and shown again while the first step was opening', async () => {
    const { hidden, shown, restarting } = restartAsked()
    hidden()
    shown()
    gate.release()
    await restarting
    expect(useUi.getState().presenting).toMatchObject({ index: 0 })
    expect(useUi.getState().presenting?.playing).toBeUndefined()
  })

  it('a scenario chosen while the first step was opening is the one on show, in its own diagram, and is not played', async () => {
    const { restarting } = restartAsked()
    const switching = presentFlow('f2')
    gate.release()
    await restarting
    await switching
    expect(useUi.getState().presenting).toMatchObject({ flowId: 'f2', index: 0, away: null })
    expect(useDiagrams.getState().id).toBe('lake')
    expect(useUi.getState().presenting?.playing).toBeUndefined()
  })

  it('a step taken by hand while the first step was opening is the one on show, in its own diagram, and is not played', async () => {
    const { restarting } = restartAsked()
    const stepping = goToStep(1)
    gate.release()
    await restarting
    await stepping
    expect(useUi.getState().presenting).toMatchObject({ flowId: 'f1', index: 1, away: null })
    expect(useDiagrams.getState().id).toBe('lake')
    expect(useUi.getState().presenting?.playing).toBeUndefined()
  })

  it('Play pressed again while the first step was opening plays it off', async () => {
    const { restarting } = restartAsked()
    await toggleAutoPlay()
    gate.release()
    await restarting
    expect(useUi.getState().presenting).toMatchObject({ index: 0 })
    expect(useUi.getState().presenting?.playing).toBeUndefined()
  })
})

describe('steps asked for during a slow step', () => {
  /** Holds the opening of the detail until released, as a slow first load of the pack files would. */
  let gate: ReturnType<typeof promiseGate>

  beforeEach(async () => {
    gate = promiseGate()
    useDiagramStorage(await openLake())
    useDiagram.setState({ prepare: () => gate.waiting })
    useUi.setState(useUi.getInitialState(), true)
  })

  afterEach(() => {
    for (const cleanup of cleanups.splice(0)) cleanup()
    vi.unstubAllGlobals()
  })

  /** Puts the talk on the first step of the scenario whose second step is inside the detail. */
  function onThroughStep() {
    useUi.setState({ presenting: { flowId: 'f3', index: 0, generation: 99, away: null } })
  }

  it('each go on from where the one before landed', async () => {
    onThroughStep()
    const opening = stepPresentation('next')
    const goingOn = stepPresentation('next')
    gate.release()
    await opening
    await goingOn
    expect(useUi.getState().presenting).toMatchObject({ flowId: 'f3', index: 2, away: null })
    expect(useDiagrams.getState().id).toBe('lake')
  })

  it('are not taken by a talk that replaced the one they were asked for', async () => {
    onThroughStep()
    const opening = stepPresentation('next')
    const goingOn = stepPresentation('next')
    // The talk ended, and another began in the detail the slow step was opening.
    useUi.setState({ presenting: { flowId: 'd1', index: 0, generation: 100, away: null } })
    gate.release()
    await opening
    await goingOn
    expect(useUi.getState().presenting).toMatchObject({ flowId: 'd1', index: 0, generation: 100 })
  })

  it('are not taken by a scenario chosen meanwhile', async () => {
    onThroughStep()
    const opening = stepPresentation('next')
    const switching = presentFlow('f1')
    const goingOn = stepPresentation('next')
    gate.release()
    await opening
    await switching
    await goingOn
    expect(useUi.getState().presenting).toMatchObject({ flowId: 'f1', index: 0, away: null })
    expect(useDiagrams.getState().id).toBe('lake')
  })
})
