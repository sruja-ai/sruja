import type { ReactFlowInstance } from '@xyflow/react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { usePresentFocus } from './presentFocus.ts'
import { usePresentationCamera } from './usePresentationCamera.ts'

// Run the camera's subscriptions on a single server render and keep their unmount callbacks (as fitCamera.test.tsx does).
// The stores are read as they stand now, as a client render reads them (testing/drawnOnce.ts).
const cleanups = vi.hoisted(() => [] as Array<() => void>)
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  useEffect(effect: () => void | (() => void)) {
    const cleanup = effect()
    if (cleanup) cleanups.push(cleanup)
  },
}))
vi.mock('zustand', async (original) => (await import('../testing/drawnOnce.ts')).drawnOnce(original))

/** How tall the talk's bar stands at the foot of the canvas: taller than the room a step's fit asks for, so the fit heeds it. */
const BAR_HEIGHT = 300

/** The lit service block, in the diagram's units. */
const BLOCK = { x: 40, y: 40, width: 210, height: 64 }

function unmount() {
  for (const cleanup of cleanups.splice(0)) cleanup()
}

afterEach(() => {
  unmount()
  vi.unstubAllGlobals()
  usePresentFocus.getState().showFull(false)
  useUi.setState(useUi.getInitialState(), true)
  useDiagram.setState(useDiagram.getInitialState(), true)
})

/**
 * A talk on the first step of a two-step service-to-database flow, on a canvas 1024 by 900 with the talk's bar at its
 * foot. The observers the camera asks for are kept, so the test can tell them the canvas changed size.
 */
function scene({ presenting = true, follow = true, full = false, width = 1024, offset = 0 } = {}) {
  const size = { w: width, h: 900 }
  const element = { get clientWidth() { return size.w }, get clientHeight() { return size.h } }
  // The canvas around the flow, sized as the flow is.
  const canvas = {
    get clientWidth() { return size.w },
    get clientHeight() { return size.h },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: size.w, height: size.h }),
    querySelector: () => null,
  }
  // The bar stands at the foot of the canvas as it is sized now.
  const bar = { getBoundingClientRect: () => ({ left: 0, top: size.h - BAR_HEIGHT, width: size.w, height: BAR_HEIGHT }) }
  vi.stubGlobal('document', { querySelector: (selector: string) => ({ '.react-flow': element, '.canvas': canvas, '.present': bar })[selector] ?? null })
  vi.stubGlobal('window', { matchMedia: () => ({ matches: false }) })
  const observers: ResizeObserverCallback[] = []
  vi.stubGlobal('ResizeObserver', class {
    constructor(callback: ResizeObserverCallback) { observers.push(callback) }
    observe() {}
    disconnect() {}
  })
  const setViewport = vi.fn()
  const flow = {
    getNodes: () => [{ id: 'svc' }, { id: 'db' }],
    getNodesBounds: () => BLOCK,
    getViewport: () => ({ x: offset, y: 0, zoom: 1 }),
    setViewport,
  } as unknown as ReactFlowInstance
  useDiagram.setState({
    model: {
      ...model([node('svc', 'service'), node('db', 'database')], [edge('svc', 'db')]),
      flows: [{
        id: 'f1', name: 'Save an order', steps: [
          { id: 's1', type: 'process', caption: 'The customer places an order.', nodes: ['svc'] },
          { id: 's2', type: 'message', caption: 'The API saves the order in the database.', edge: 'svc->db' },
        ],
      }],
    },
  })
  useUi.setState({ presenting: presenting ? { flowId: 'f1', index: 0, away: null } : null, followCamera: follow })
  if (full) usePresentFocus.getState().showFull(true)
  function Camera() {
    usePresentationCamera(flow)
    return null
  }
  renderToStaticMarkup(<Camera />)
  return {
    setViewport,
    observers,
    resize: (w: number, h: number) => {
      size.w = w
      size.h = h
      for (const observer of observers) observer([], {} as ResizeObserver)
    },
  }
}

// Found by measurement in the three engines: a talk fitted on a canvas 1024 by 900 and then shrunk to 1024 by 664 kept its
// camera where it was, and the lower lit block's centre landed behind the bar that had moved up with the canvas. The canvas's
// own observer of its size leaves the camera to the talk, so the talk follows the change itself.
describe('the camera of a talk on a canvas that changes size', () => {
  it('fits the step on show again in the canvas as it is sized now, so what it lights stays above the bar', () => {
    const { setViewport, resize } = scene()
    const views = () => setViewport.mock.calls.map(([view]) => view)
    expect(views()).toHaveLength(1)
    expect(views()[0]?.zoom).toBe(1.25)
    // Centred in the 900-tall canvas: the block stands 410 to 490, above the bar at 600.
    expect(views()[0]?.y).toBeCloseTo(360)

    resize(1024, 664)
    expect(views()).toHaveLength(2)
    expect(setViewport.mock.calls[1]?.[1]).toEqual({ duration: 250 })
    const again = views()[1]
    expect(again?.zoom).toBe(1.25)
    // Left where it was, the block's foot stood at 490, under the bar at 364. Fitted again, the bar's room holds it 12px clear.
    expect((again?.y ?? 0) + (BLOCK.y + BLOCK.height) * (again?.zoom ?? 0)).toBeLessThan(664 - BAR_HEIGHT)
    expect(again?.y).toBeCloseTo(222)
  })

  it('moves nothing when told of the canvas and its size is the same', () => {
    const { setViewport, resize } = scene()
    resize(1024, 900)
    expect(setViewport).toHaveBeenCalledTimes(1)
  })

  it('recovers an offscreen step on a phone with following off', () => {
    const { setViewport } = scene({ follow: false, width: 390, offset: -3000 })
    expect(setViewport).toHaveBeenCalledTimes(1)
    const { x, zoom } = setViewport.mock.calls[0]![0]
    const center = x + (BLOCK.x + BLOCK.width / 2) * zoom
    expect(center).toBeGreaterThan(0)
    expect(center).toBeLessThan(390)
  })

  it('leaves the camera to a presenter who turned following off', () => {
    const { setViewport, observers, resize } = scene({ follow: false })
    expect(observers).toHaveLength(0)
    resize(1024, 664)
    expect(setViewport).not.toHaveBeenCalled()
  })

  it('asks nothing of the canvas size while no talk is on', () => {
    const { observers } = scene({ presenting: false })
    expect(observers).toHaveLength(0)
  })

  it('fits the whole architecture when the presenter asks for it, though the step lights one block', () => {
    const { setViewport } = scene({ full: true })
    // The whole diagram is fitted at the talk's own ceiling of 1, not at the close-in zoom a step asks for.
    expect(setViewport.mock.calls[0]?.[0]?.zoom).toBe(1)
  })

  it('takes the whole architecture back when the talk ends, so the next one opens on its steps alone', () => {
    usePresentFocus.getState().showFull(true)
    scene({ presenting: false })
    expect(usePresentFocus.getState().full).toBe(false)
  })
})
