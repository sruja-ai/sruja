import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Flow } from '../model/types.ts'
import { present, stepPresentation, useStage } from './playback.ts'
import { setAutoPlaying, toggleAutoPlay, useAutoPlay } from './autoPlay.ts'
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

  it('Play at the end starts again from the first step, playing', () => {
    useUi.setState({ presenting: { flowId: 'f1', index: 2, away: null } })
    toggleAutoPlay()
    expect(useUi.getState().presenting).toMatchObject({ index: 0, playing: true })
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

/**
 * Puts a talk on screen with the page as a browser shows it: visible, with or without less motion. Returns the ways
 * to hide and show the tab again.
 */
function show({ playing, reduced, away }: Showing = {}) {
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
  vi.stubGlobal('window', { matchMedia: () => ({ matches: reduced === true }) })
  useUi.setState({ presenting: { flowId: 'f1', index: 0, away: away ?? null, ...(playing ? { playing } : {}) } })
  rerender()
  const tell = (now: DocumentVisibilityState) => {
    visibility = now
    listeners.visibilitychange?.()
  }
  return { hidden: () => tell('hidden'), shown: () => tell('visible') }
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
