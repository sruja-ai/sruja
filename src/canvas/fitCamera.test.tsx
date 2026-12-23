import type { ReactFlowInstance } from '@xyflow/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useDiagrams } from '../state/diagrams.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { model, node } from '../testing/fixtures.ts'
import { centreOfView, fullyOnScreen, showAdded, whollyInView, withFootRoom } from './focus.ts'
import { useFitOptions } from './useFitOptions.ts'
import { useKeptView } from './useKeptView.ts'

// Run the canvas subscriptions on a single server render and keep their unmount callbacks.
const cleanups = vi.hoisted(() => [] as Array<() => void>)
vi.mock('react', async original => ({
  ...await original<typeof import('react')>(),
  useEffect(effect: () => void | (() => void)) {
    const cleanup = effect()
    if (cleanup) cleanups.push(cleanup)
  },
}))

function unmount() {
  for (const cleanup of cleanups.splice(0)) cleanup()
}

afterEach(() => {
  unmount()
  vi.unstubAllGlobals()
  useUi.setState(useUi.getInitialState(), true)
  useDiagrams.setState(useDiagrams.getInitialState(), true)
  useDiagram.setState(useDiagram.getInitialState(), true)
})

function mountCamera() {
  const save = vi.fn()
  const leave = () => useUi.getState().setViewFollows(false)
  let camera!: ReturnType<typeof useKeptView> & ReturnType<typeof useFitOptions>
  function Camera() {
    camera = { ...useKeptView(leave, save), ...useFitOptions(useUi.getState().presenting) }
    return null
  }
  renderToStaticMarkup(<Camera />)
  return { ...camera, save }
}

describe('keeping a fitted wide diagram', () => {
  const fitted = { x: 16, y: 50, zoom: 0.16 }

  it('allows Fit below the opening floor and follows the whole view until a manual move', () => {
    const camera = mountCamera()
    expect(camera.initialFitOptions.minZoom).toBe(0.6)
    expect(camera.fitButtonOptions.minZoom).toBe(0)
    camera.onMoveEnd(null, fitted)
    expect(camera.save).toHaveBeenCalledWith(fitted)
    expect(useUi.getState().viewFollows).toBe(true)
    camera.onMoveEnd({ type: 'mouseup' } as MouseEvent, { ...fitted, zoom: 0.3 })
    expect(useUi.getState().viewFollows).toBe(false)
    expect(camera.save).toHaveBeenCalledTimes(2)
  })

  it('keeps an unfinished move once and ignores a late move after switching diagrams', () => {
    const camera = mountCamera()
    camera.moving(fitted)
    unmount()
    expect(camera.save).toHaveBeenCalledExactlyOnceWith(fitted)
    useDiagrams.setState({ id: 'another' })
    camera.onMoveEnd(null, { ...fitted, zoom: 1 })
    expect(camera.save).toHaveBeenCalledTimes(1)
  })

  it('never saves a pending fit to a different diagram', () => {
    const camera = mountCamera()
    camera.moving(fitted)
    useDiagrams.setState({ id: 'another' })
    unmount()
    expect(camera.save).not.toHaveBeenCalled()
  })

  it('does not overwrite a saved fit with presentation camera movements', () => {
    const camera = mountCamera()
    useUi.setState({ presenting: { flowId: 'demo', index: 0, away: null } })
    camera.onMoveEnd(null, { ...fitted, zoom: 1 })
    camera.moving({ ...fitted, zoom: 1.25 })
    unmount()
    expect(camera.save).not.toHaveBeenCalled()
  })
})

describe('floating controls over a fitted camera', () => {
  function scene() {
    // The canvas starts at (50, 100). Controls cover (10, 450) to (70, 590) in it.
    const box = (left: number, top: number, width: number, height: number) => ({
      getBoundingClientRect: () => ({ left, top, width, height }),
    })
    const canvas = {
      ...box(50, 100, 800, 600), clientWidth: 800, clientHeight: 600,
      querySelector: (selector: string) => selector === '.react-flow__controls' ? box(60, 550, 60, 140) : null,
    }
    const panel = box(650, 100, 200, 600)
    vi.stubGlobal('document', { querySelector: (selector: string) => selector === '.app__body > .inspector' ? panel : canvas })
    const setViewport = vi.fn()
    const flow = {
      getViewport: () => ({ x: 20, y: 40, zoom: 0.125 }),
      getNodesBounds: ([id]: string[]) => ({ x: id === 'panel' ? 4800 : id === 'clear' ? 400 : 0, y: 3600, width: 200, height: 64 }),
      screenToFlowPosition: (point: { x: number; y: number }) => point,
      setViewport,
    } as unknown as ReactFlowInstance
    return { flow, setViewport }
  }

  it('distinguishes canvas bounds from the space visible beside zoom controls and Review', () => {
    const { flow } = scene()
    for (const id of ['controls', 'panel']) {
      expect(whollyInView(flow, [id], 0)).toBe(true)
      expect(fullyOnScreen(flow, [id], 0)).toBe(false)
    }
    expect(fullyOnScreen(flow, ['clear'], 0)).toBe(true)
    expect(centreOfView(flow)).toEqual({ x: 344, y: 400 })
  })

  it('pans a newly added block clear of the controls without changing a sub-20% zoom', () => {
    const { flow, setViewport } = scene()
    const drawing = model([node('added', 'service')])
    drawing.layout.added = { x: 0, y: 3600, w: 200, h: 64 }
    useDiagram.setState({ model: drawing })
    showAdded(flow, 'added')
    expect(setViewport).toHaveBeenCalledExactlyOnceWith({ x: 80, y: -20, zoom: 0.125 }, { duration: 250 })
  })
})

describe('the banner of a comparison over the canvas', () => {
  it('covers what is under it, and a fit leaves room for it on a phone', () => {
    // A canvas 390 by 700 with a banner from 16 to 150 down it.
    const box = (top: number, width: number, height: number) => ({ getBoundingClientRect: () => ({ left: 0, top, width, height }) })
    const canvas = { ...box(0, 390, 700), clientWidth: 390, clientHeight: 700, querySelector: (selector: string) => (selector.includes('comparison-banner') ? box(16, 390, 134) : null) }
    vi.stubGlobal('document', { querySelector: (selector: string) => (selector === '.app__body > .inspector' ? null : canvas) })
    vi.stubGlobal('window', { matchMedia: () => ({ matches: true }) })
    const flow = {
      getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
      getNodesBounds: ([id]: string[]) => ({ x: 100, y: id === 'under' ? 40 : 200, width: 150, height: 64 }),
    } as unknown as ReactFlowInstance

    expect(fullyOnScreen(flow, ['under'], 24)).toBe(false)
    expect(fullyOnScreen(flow, ['clear'], 24)).toBe(true)
    expect(withFootRoom(80)).toMatchObject({ top: 162 })
  })
})
