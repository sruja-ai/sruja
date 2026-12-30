import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactFlowInstance } from '@xyflow/react'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { getViewportForBounds } from '@xyflow/react'
import { diagramWhollyInView, firstFit, firstFitOptions, fitWhole, fitLinkedBlock, fitZoomOfWhole, followFromOpening, inCanvas, keepWhole, putViewBack, revealTarget, shiftToShow, showBlock, showMoved, withoutZoomingIn, lookAtBlocks, READABLE_FIT } from './focus.ts'

describe('moving the view to show a block', () => {
  // A canvas 900 by 822, and a block 200 by 64 at a given corner.
  const size = { w: 900, h: 822 }
  const block = (x: number, y: number) => ({ x, y, w: 200, h: 64 })
  // The small map on that canvas: its top 696 down it, 152 by 104, ending 15 from the right.
  const map = { x: 733, y: 696, w: 152, h: 104 }

  it('moves nothing while the block is already on show, with room to spare', () => {
    expect(shiftToShow(block(300, 300), size, 80)).toEqual({ x: 0, y: 0 })
  })

  it('moves by exactly as much as brings the block in from the edge it is past', () => {
    // Past the right edge, its right side is at 1000 where 820 is the furthest it may be.
    expect(shiftToShow(block(800, 300), size, 80)).toEqual({ x: -180, y: 0 })
    expect(shiftToShow(block(40, 300), size, 80)).toEqual({ x: 40, y: 0 })
    expect(shiftToShow(block(300, 780), size, 80)).toEqual({ x: 0, y: -102 })
    expect(shiftToShow(block(300, 20), size, 80)).toEqual({ x: 0, y: 60 })
  })

  // Found by hand at 1017 wide, where the canvas is 477 across: a service added at 250 per cent is 500 wide, and stood with
  // 103 pixels of its left side off the canvas, while 80 pixels of the canvas stood empty to its right.
  describe('a block with not the room on both sides', () => {
    // A canvas 477 by 722, as it is in a window 1017 wide and 800 tall.
    const size = { w: 477, h: 722 }

    it('goes to the middle of what there is, and moves nothing while it is there', () => {
      // 400 wide at 200 per cent: there is 38 and a half to spare on each side.
      const block = (x: number, y: number) => ({ x, y, w: 400, h: 128 })
      expect(shiftToShow(block(38.5, 297), size, 80)).toEqual({ x: 0, y: 0 })
      // Standing 60 from the left edge, 37 of it was past the right.
      expect(shiftToShow(block(60, 297), size, 80)).toEqual({ x: -21.5, y: 0 })
      // Standing 20 from the right edge, 18 and a half of it was past the left.
      expect(shiftToShow(block(-18.5, 297), size, 80)).toEqual({ x: 57, y: 0 })
    })

    it('is shown from its left edge where it is as wide as the canvas, and from its top where it is as tall', () => {
      // A group, 480 wide at 100 per cent, put in the middle of the view: 11 and a half of it stood out on each side.
      expect(shiftToShow({ x: -11.5, y: 201, w: 480, h: 320 }, size, 80)).toEqual({ x: 11.5, y: 0 })
      // The same group, all but its left edge past the right of the canvas.
      expect(shiftToShow({ x: 450, y: 201, w: 480, h: 320 }, size, 80)).toEqual({ x: -450, y: 0 })
      // The same group at 250 per cent, 1200 by 800, put in the middle of the view: 39 of it stood out above and below.
      expect(shiftToShow({ x: -361.5, y: -39, w: 1200, h: 800 }, size, 80)).toEqual({ x: 361.5, y: 39 })
    })
  })

  it('lifts the block clear of what stands at the foot of the canvas, once it has moved sideways', () => {
    // Moved in from the right, the block lies from 620 to 820, which is over the map: its bottom, at 704, goes 12 above the map's top.
    expect(shiftToShow(block(740, 640), size, 80, [map])).toEqual({ x: -120, y: -20 })
    // Clear of the map across the canvas, it has only the edge of the canvas to keep away from.
    expect(shiftToShow(block(300, 700), size, 80, [map])).toEqual({ x: 0, y: -22 })
  })
})

describe('showing on the canvas what a question is about', () => {
  it('picks it out and leaves the tab open, so that the review stays to be read', async () => {
    // Nothing here has a canvas, so the view is not asked to move.
    vi.stubGlobal('document', { querySelector: () => null })
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('svc', 'service'), node('db', 'database')], [edge('svc', 'db')]))
    useUi.setState({ tab: 'review', selected: { nodes: [], edges: [] } })

    revealTarget('svc', {} as ReactFlowInstance, useDiagram.getState().model)
    expect([useUi.getState().selected.nodes, useUi.getState().tab]).toEqual([['svc'], 'review'])

    // A connection is picked out the same way.
    revealTarget('svc->db', {} as ReactFlowInstance, useDiagram.getState().model)
    expect([useUi.getState().selected.edges, useUi.getState().tab]).toEqual([['svc->db'], 'review'])
    vi.unstubAllGlobals()
  })
})

describe('looking at some blocks', () => {
  afterEach(() => vi.unstubAllGlobals())
  /** A phone-sized canvas seen at `x`, with a cluster of blocks 1000 wide and an unrelated block far away. */
  const phoneAt = (x: number) => {
    vi.stubGlobal('document', { querySelector: (selector: string) => (selector === '.react-flow' ? { clientWidth: 390, clientHeight: 700 } : null), querySelectorAll: () => [] })
    const getNodesBounds = (ids: string[]) => (ids.includes('distant1') ? { x: 0, y: 0, width: 9200, height: 5064 } : ids.length === 1 ? { x: 0, y: 0, width: 200, height: 64 } : { x: 0, y: 0, width: 1000, height: 300 })
    const setViewport = vi.fn<(viewport: { x: number; y: number; zoom: number }) => Promise<boolean>>(async () => true)
    return { setViewport, flow: { getNodesBounds, setViewport, getZoom: () => 1, getViewport: () => ({ x, y: 100, zoom: 1 }) } as unknown as ReactFlowInstance }
  }

  it('fits only those named, whatever else is drawn', () => {
    const { flow, setViewport } = phoneAt(50)
    lookAtBlocks(flow, ['svc1', 'db1'])
    const [{ x, y, zoom }] = setViewport.mock.calls[0]!
    expect(x).toBeGreaterThanOrEqual(0)
    expect(x + 1000 * zoom).toBeLessThanOrEqual(390)
    expect(y).toBeGreaterThanOrEqual(0)
    expect(y + 300 * zoom).toBeLessThanOrEqual(700)
    expect(zoom).toBeLessThan(1)
  })

  it('leaves the view alone while they are all in sight, and never zooms in', () => {
    const seen = phoneAt(50)
    lookAtBlocks(seen.flow, ['svc1'])
    lookAtBlocks(seen.flow, [])
    expect(seen.setViewport).not.toHaveBeenCalled()
    const unseen = phoneAt(-900)
    lookAtBlocks(unseen.flow, ['svc1'])
    expect(unseen.setViewport.mock.calls[0]![0].zoom).toBeLessThanOrEqual(1)
  })
})

describe('whether the whole diagram is on show', () => {
  // A canvas 900 by 722, and what a view of it is.
  const size = { w: 900, h: 722 }
  // In the shape the canvas library gives a diagram's bounds.
  const box = (x: number, y: number, width: number, height: number) => ({ x, y, width, height })

  it('is so while every block is inside the canvas, and not once one stands past an edge', () => {
    // The view as it is at the start: 100 per cent, from the canvas's own corner.
    const start = { x: 0, y: 0, zoom: 1 }
    expect(inCanvas(box(80, 60, 740, 602), start, size, 0)).toBe(true)
    // Past the right edge, the bottom, the left and the top, by one each.
    expect(inCanvas(box(80, 60, 821, 602), start, size, 0)).toBe(false)
    expect(inCanvas(box(80, 60, 740, 663), start, size, 0)).toBe(false)
    expect(inCanvas(box(-1, 60, 740, 602), start, size, 0)).toBe(false)
    expect(inCanvas(box(80, -1, 740, 602), start, size, 0)).toBe(false)
  })

  it('is worked out from what the view shows, so at twice the size a quarter of the canvas is on show', () => {
    // Twice as large, with 80 and 60 left at the top left: the canvas shows 450 by 361 of the diagram from 80 and 60 in.
    const twice = { x: -160, y: -120, zoom: 2 }
    expect(inCanvas(box(80, 60, 450, 361), twice, size, 0)).toBe(true)
    expect(inCanvas(box(80, 60, 451, 361), twice, size, 0)).toBe(false)
    expect(inCanvas(box(80, 60, 450, 362), twice, size, 0)).toBe(false)
  })

  it('asks, for a margin, for that much room inside each edge', () => {
    const start = { x: 0, y: 0, zoom: 1 }
    // The whole canvas, filled corner to corner: on show with nothing to spare.
    expect(inCanvas(box(0, 0, 900, 722), start, size, 0)).toBe(true)
    expect(inCanvas(box(0, 0, 900, 722), start, size, 24)).toBe(false)
    expect(inCanvas(box(24, 24, 852, 674), start, size, 24)).toBe(true)
  })
})

describe('the first fit of a drawing, in one move', () => {
  afterEach(() => vi.unstubAllGlobals())
  /** A canvas 1100 by 820 with a drawing 1872 by 1136 whose top is at -28, as the GCP data lake's is, or one of any other size. */
  const drawn = (width = 1872, height = 1136, canvas = true) => {
    vi.stubGlobal('document', { querySelector: (selector: string) => (canvas && selector === '.react-flow' ? { clientWidth: 1100, clientHeight: 820 } : null), querySelectorAll: () => [] })
    const setViewport = vi.fn<(viewport: { x: number; y: number; zoom: number }) => Promise<boolean>>(async () => true)
    const flow = { getNodes: () => [{ id: 'iam' }, { id: 'api' }], getNodesBounds: () => ({ x: -28, y: -28, width, height }), setViewport } as unknown as ReactFlowInstance
    return { flow, setViewport }
  }
  const bounds = { x: -28, y: -28, width: 1872, height: 1136 }

  it('is the readable floor with the top of the drawing at the room a fit leaves at the head of the canvas, where the floor stopped the whole fit', () => {
    const { flow, setViewport } = drawn()
    firstFit(flow, firstFitOptions(false))
    // One move, not a fit and then a correction: a second move shows the drawing twice, once wrong.
    expect(setViewport).toHaveBeenCalledTimes(1)
    const [viewport] = setViewport.mock.calls[0]!
    // Across, and in zoom, what the canvas library's own fit makes of it; its room at the foot let the top of the drawing go up
    // under the Add button and the way into a talk, and the first fit brings it back to the 80 the fit asks for.
    const own = getViewportForBounds(bounds, 1100, 820, READABLE_FIT, 1, 80)
    expect([viewport.zoom, viewport.x]).toEqual([READABLE_FIT, own.x])
    expect(own.y + bounds.y * own.zoom).toBeLessThan(80)
    expect(viewport.y + bounds.y * viewport.zoom).toBe(80)
  })

  it('is the canvas library\'s own fit untouched where the whole drawing fits, and nothing with no canvas or nothing drawn', () => {
    // A drawing 400 by 300 fits at 100 per cent with the room it asks for on every side: the top already has its room.
    const small = drawn(400, 300)
    firstFit(small.flow, firstFitOptions(false))
    expect(small.setViewport).toHaveBeenCalledExactlyOnceWith(getViewportForBounds({ x: -28, y: -28, width: 400, height: 300 }, 1100, 820, READABLE_FIT, 1, 80), { duration: undefined })
    // With no canvas on the page, nothing moves.
    const noCanvas = drawn(400, 300, false)
    firstFit(noCanvas.flow, firstFitOptions(false))
    expect(noCanvas.setViewport).not.toHaveBeenCalled()
    vi.stubGlobal('document', { querySelector: (selector: string) => (selector === '.react-flow' ? { clientWidth: 1100, clientHeight: 820 } : null), querySelectorAll: () => [] })
    const empty = { getNodes: () => [], getNodesBounds: () => ({ x: 0, y: 0, width: 0, height: 0 }), setViewport: vi.fn() } as unknown as ReactFlowInstance
    firstFit(empty, firstFitOptions(false))
    expect(empty.setViewport).not.toHaveBeenCalled()
  })
})

describe('keeping the whole diagram on show as the canvas changes size', () => {
  // A diagram 1000 by 500, fitted in a canvas 1160 by 660: 100 per cent, with 80 around it.
  const bounds = { x: 0, y: 0, width: 1000, height: 500 }
  const fitted = { x: 80, y: 80, zoom: 1 }
  // The canvas the review panel leaves when it comes back at 1440 wide.
  const now = { w: 900, h: 660 }

  /** A canvas as it is sized now, with the view above on it. */
  const canvasNow = (nodes = ['lb1', 'svc1'], size = now) => {
    vi.stubGlobal('document', { querySelector: (selector: string) => (selector === '.react-flow' ? { clientWidth: size.w, clientHeight: size.h } : null) })
    const setViewport = vi.fn()
    const flow = { getNodes: () => nodes.map((id) => ({ id })), getNodesBounds: () => bounds, getViewport: () => ({ ...fitted }), setViewport, fitView: vi.fn() } as unknown as ReactFlowInstance
    return { flow, setViewport }
  }
  afterEach(() => vi.unstubAllGlobals())

  it('fits the whole diagram again, in the canvas as it is sized now, where all of it was on show before', () => {
    // It was fitted to 1160 by 660, with 80 around it, so it stood from 80 to 1080 across.
    const { flow, setViewport } = canvasNow()
    useUi.getState().setViewFollows(false)

    keepWhole(flow, { w: 1160, h: 660 }, 250)

    // 740 across in a canvas 900 wide is 74 per cent, centred: 80 on each side, and 145 above and below.
    expect(setViewport).toHaveBeenCalledExactlyOnceWith({ x: 80, y: 145, zoom: 0.74 }, { duration: 250 })
    // The fit is the app's, with the room a fit leaves; and whether the view follows is left to the canvas to say.
    expect(useUi.getState().viewFollows).toBe(false)
  })

  it('moves nothing where the diagram already stood past the edge of the canvas before', () => {
    // Fitted whole to 1160, then 260 taken from the canvas with nothing refitted: its right side stood 180 past a canvas 900 wide.
    const { flow, setViewport } = canvasNow()

    keepWhole(flow, { w: 900, h: 660 }, 250)

    expect(setViewport).not.toHaveBeenCalled()
  })

  it('moves nothing while there is nothing drawn', () => {
    const { flow, setViewport } = canvasNow([])

    keepWhole(flow, { w: 1160, h: 660 }, 250)

    expect(setViewport).not.toHaveBeenCalled()
  })

  it('is so, for a diagram that has just gone on screen, from a fit and from a saved view that has the whole diagram in it', () => {
    useUi.getState().setViewFollows(false)

    // One that opens on a fit.
    followFromOpening(canvasNow().flow, ['lb1', 'svc1'], false)
    expect(useUi.getState().viewFollows).toBe(true)

    // One that opens on the view saved from a fit in a canvas 1160 by 660, in a canvas that size still.
    useUi.getState().setViewFollows(false)
    followFromOpening(canvasNow(undefined, { w: 1160, h: 660 }).flow, ['lb1', 'svc1'], true)
    expect(useUi.getState().viewFollows).toBe(true)
  })

  it('is not so for a saved view with part of the diagram off screen, and nothing is said while nothing is drawn', () => {
    // The same view in a canvas 900 wide, as when the window is narrower than it was: its right side stood 180 past the edge.
    followFromOpening(canvasNow().flow, ['lb1', 'svc1'], true)
    expect(useUi.getState().viewFollows).toBe(false)

    // With nothing drawn, what was set before stands.
    useUi.getState().setViewFollows(true)
    followFromOpening(canvasNow([]).flow, [], true)
    expect(useUi.getState().viewFollows).toBe(true)
  })

  it('is what a fit of the whole diagram makes the view go on doing, from then on', () => {
    useUi.getState().setViewFollows(false)
    const { flow } = canvasNow()

    fitWhole(flow)

    expect(useUi.getState().viewFollows).toBe(true)
  })
})

/*
 * A fit of the whole diagram was floored at the 20 per cent the hand can zoom to, so a wide diagram on a phone-sized
 * canvas was clipped to the middle part of itself: found by hand at windows 320 by 625 and 320 by 681. The whole of it
 * is on show now, at whatever zoom that takes, with the room for what floats over the canvas still left, and with the
 * room itself giving way where a short landscape canvas cannot spare it.
 */
describe('the fit of a wide diagram on a phone-sized canvas', () => {
  // A diagram 1800 by 1000, and a view of it from before that had the whole of it on show.
  const bounds = { x: 0, y: 0, width: 1800, height: 1000 }
  const before = { w: 1900, h: 1100 }

  /** A phone-sized canvas `size`, with the buttons for the zoom standing `stand` up from its foot, which says what was set on it. */
  const phoneCanvas = (size: { w: number; h: number }, stand = 164) => {
    vi.stubGlobal('window', { matchMedia: (query: string) => ({ matches: query === '(max-width: 599px)' }) })
    vi.stubGlobal('document', {
      querySelector: (selector: string) =>
        selector === '.react-flow'
          ? { clientWidth: size.w, clientHeight: size.h }
          : selector === '.canvas'
            ? {
                clientWidth: size.w,
                clientHeight: size.h,
                getBoundingClientRect: () => ({ left: 0, top: 0, width: size.w, height: size.h }),
                querySelector: (within: string) => (within === '.react-flow__controls' ? { getBoundingClientRect: () => ({ left: 8, top: size.h - stand + 12, width: 52, height: 140 }) } : null),
              }
            : null,
    })
    const setViewport = vi.fn()
    const flow = { getNodes: () => ['lb1', 'svc1'], getNodesBounds: () => bounds, getViewport: () => ({ x: 80, y: 80, zoom: 1 }), setViewport, fitView: vi.fn() } as unknown as ReactFlowInstance
    return { flow, setViewport }
  }
  afterEach(() => vi.unstubAllGlobals())

  it('shows the whole of it at 16 per cent, below the floor the hand can zoom to, fitted again as the canvas changes size', () => {
    // At 320 by 625 the fit was clamped to 20 per cent, and 288 pixels of canvas held only 1440 of the diagram's
    // 1800. With 56 left at the top and 164 for the buttons at the foot, the whole of it is on show at 16.
    const { flow, setViewport } = phoneCanvas({ w: 320, h: 625 })

    keepWhole(flow, before, 250)

    expect(setViewport).toHaveBeenCalledExactlyOnceWith({ x: 16, y: 232.5, zoom: 0.16 }, { duration: 250 })
  })

  it('shows the whole of it at 320 by 681 as well, where the diagram has the more height to spare', () => {
    const { flow, setViewport } = phoneCanvas({ w: 320, h: 681 })

    keepWhole(flow, before, 250)

    expect(setViewport).toHaveBeenCalledExactlyOnceWith({ x: 16, y: 260.5, zoom: 0.16 }, { duration: 250 })
  })

  it('is fitted whole again as a talk ends, at the same zoom below the floor', () => {
    const { flow, setViewport } = phoneCanvas({ w: 320, h: 625 })

    putViewBack(flow, null, false)

    expect(setViewport).toHaveBeenCalledExactlyOnceWith({ x: 16, y: 232.5, zoom: 0.16 }, { duration: undefined })
  })

  it('keeps somewhere to put the diagram on a canvas too short to spare the room, where the room gives way', () => {
    // A short landscape canvas 560 by 240, with 184 standing at its foot: 56 and 184 together would have been the
    // whole of its height, and the fit nowhere to put the diagram at all. The room gives way to three quarters of
    // the canvas, and the whole of the diagram is on show at 6 per cent.
    const { flow, setViewport } = phoneCanvas({ w: 560, h: 240 }, 184)

    keepWhole(flow, before, 250)

    expect(setViewport).toHaveBeenCalledExactlyOnceWith({ x: 226, y: 42, zoom: 0.06 }, { duration: 250 })
  })

  it('is fitted by the 1 key with no floor of its own, at whatever zoom shows all of it', () => {
    vi.stubGlobal('document', { querySelector: () => null })
    const fitView = vi.fn()

    fitWhole({ fitView } as unknown as ReactFlowInstance)

    expect(fitView).toHaveBeenCalledExactlyOnceWith({ padding: 80, duration: 400, maxZoom: 1, minZoom: 0 })
  })
})

/*
 * The fits that must not zoom in hold the zoom the view is at, and a whole diagram fitted below the floor the hand
 * can reach leaves the view below it: asked not to zoom in from there, a fit must not be pushed up to the floor.
 */
describe('a fit that must not zoom in', () => {
  it('is capped at the zoom it holds, and floored no higher than it', () => {
    expect(withoutZoomingIn(1)).toEqual({ minZoom: 0.2, maxZoom: 1 })
    expect(withoutZoomingIn(0.16)).toEqual({ minZoom: 0, maxZoom: 0.16 })
  })

  it('can zoom out further below the floor when it shows what a change moved off screen', () => {
    // The view the whole fit left at 16 per cent, with the diagram it shows 1800 wide.
    vi.stubGlobal('document', { querySelector: (selector: string) => (selector === '.react-flow' ? { clientWidth: 320, clientHeight: 625 } : null) })
    const fitView = vi.fn()
    const flow = { fitView, getZoom: () => 0.16, getNodesBounds: () => ({ x: 0, y: 0, width: 1800, height: 1000 }), getViewport: () => ({ x: 16, y: 0, zoom: 0.16 }) } as unknown as ReactFlowInstance

    showMoved(flow, ['svc'])

    expect(fitView).toHaveBeenCalledExactlyOnceWith({ padding: 80, minZoom: 0, maxZoom: 0.16, duration: 350 })
  })
})

/*
 * A talk moves the camera to each of its steps, and keeps none of where it went as the diagram's view. When it ends the view is put
 * back. Found by hand: leaving "Place an order" from its fifth step, in a window 1440 wide, left the view at 125 per cent with four
 * of the seven blocks behind the review panel, while the view was still said to be showing the whole diagram.
 */
describe('the view after a talk', () => {
  // The same diagram, 1000 by 500, and the canvas as it is sized once the panels are back: 900 by 660.
  const bounds = { x: 0, y: 0, width: 1000, height: 500 }
  // A view moved by hand: twice the size, with the top left of the diagram 300 past the left of the canvas.
  const byHand = { x: -300, y: 40, zoom: 2 }

  /** A canvas as it is sized now, with nothing fitted to it, which says what was set on it. */
  const canvasNow = (nodes = ['lb1', 'svc1']) => {
    vi.stubGlobal('document', { querySelector: (selector: string) => (selector === '.react-flow' ? { clientWidth: 900, clientHeight: 660 } : null) })
    const setViewport = vi.fn()
    const flow = { getNodes: () => nodes.map((id) => ({ id })), getNodesBounds: () => bounds, getViewport: () => ({ x: 13.75, y: 85, zoom: 1.25 }), setViewport, fitView: vi.fn() } as unknown as ReactFlowInstance
    return { flow, setViewport }
  }
  afterEach(() => vi.unstubAllGlobals())

  it('is the whole diagram, fitted again in the canvas as it is sized now, where the view went on showing the whole diagram', () => {
    const { flow, setViewport } = canvasNow()

    putViewBack(flow, { x: 160, y: 136, zoom: 1 }, true)

    // The fit of a diagram 1000 by 500 in a canvas 900 by 660, with 80 around it: 74 per cent, centred.
    // At once, and not in a move: the window may still be coming back from full screen.
    expect(setViewport).toHaveBeenCalledExactlyOnceWith({ x: 80, y: 145, zoom: 0.74 }, { duration: undefined })
  })

  it('is fitted again, whole, where no view was ever kept', () => {
    const { flow, setViewport } = canvasNow()

    putViewBack(flow, null, false)

    expect(setViewport).toHaveBeenCalledExactlyOnceWith({ x: 80, y: 145, zoom: 0.74 }, { duration: undefined })
  })

  it('is the view as it was left, and nothing is fitted, where it had been moved by hand', () => {
    const { flow, setViewport } = canvasNow()

    putViewBack(flow, byHand, false)

    expect(setViewport).toHaveBeenCalledExactlyOnceWith(byHand)
  })

  it('is not moved while there is nothing drawn', () => {
    const { flow, setViewport } = canvasNow([])

    putViewBack(flow, null, true)

    expect(setViewport).not.toHaveBeenCalled()
  })
})

describe('showing a block chosen from search or Appears in', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('pans to an off-screen block without losing the current zoom', () => {
    vi.stubGlobal('document', { querySelector: (selector: string) => (selector === '.react-flow' ? { clientWidth: 900, clientHeight: 700 } : null), querySelectorAll: () => [] })
    const setViewport = vi.fn()
    // Zoomed in at 200%, with the target block off to the right at canvas x=800..1000, y=100..180 (screen x=1600..2000).
    const flow = {
      getNode: (id: string) => (id === 'email' ? { id: 'email' } : undefined),
      getNodesBounds: () => ({ x: 800, y: 100, width: 200, height: 80 }),
      getViewport: () => ({ x: 0, y: 0, zoom: 2 }),
      setViewport,
    } as unknown as ReactFlowInstance

    showBlock(flow, 'email', 250)

    expect(setViewport).toHaveBeenCalledExactlyOnceWith({ x: -1180, y: 0, zoom: 2 }, { duration: 250 })
  })
})

/*
 * A drawing that opens with no view of its own is fitted whole. Where that fit would sit under the readable line, a phone
 * opens the overview instead and a desk is told a word; a deep link's block is brought to a readable size. The zoom the
 * fit would take is what those asks are decided by.
 */
describe('the zoom a whole fit would take', () => {
  afterEach(() => vi.unstubAllGlobals())

  /** A canvas 900 by 660, with a diagram of the given size drawn on it. */
  const drawn = (width: number, height: number) => {
    vi.stubGlobal('document', { querySelector: (selector: string) => (selector === '.react-flow' ? { clientWidth: 900, clientHeight: 660 } : null) })
    return { getNodes: () => [{ id: 'svc1' }], getNodesBounds: () => ({ x: 0, y: 0, width, height }) } as unknown as ReactFlowInstance
  }

  it('is none while nothing is drawn or no canvas is on the page', () => {
    // No canvas on the page, as in a test without one.
    vi.stubGlobal('document', { querySelector: () => null })
    const flow = { getNodes: () => [{ id: 'svc1' }], getNodesBounds: () => ({ x: 0, y: 0, width: 1800, height: 1000 }) } as unknown as ReactFlowInstance
    expect(fitZoomOfWhole(flow)).toBeNull()
    // A canvas, and nothing drawn on it.
    const empty = { getNodes: () => [], getNodesBounds: () => ({ x: 0, y: 0, width: 0, height: 0 }) } as unknown as ReactFlowInstance
    expect(fitZoomOfWhole(empty)).toBeNull()
  })

  it('is 1 where the canvas already holds the drawing with room to spare', () => {
    expect(fitZoomOfWhole(drawn(400, 300))).toBe(1)
  })

  it('is the fraction of the canvas a big drawing takes, under the line the desk floor stops at', () => {
    // 740 of canvas across the drawing's 1800, with the room a fit leaves: about 41 per cent.
    expect(fitZoomOfWhole(drawn(1800, 1000))).toBeCloseTo(740 / 1800, 5)
    expect(fitZoomOfWhole(drawn(1800, 1000))).toBeLessThan(READABLE_FIT)
  })
})

describe('bringing the block of a deep link into readable view on a phone', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('fits the block named, at whatever size shows it up to a readable 1', () => {
    vi.stubGlobal('document', { querySelector: (selector: string) => (selector === '.react-flow' ? { clientWidth: 390, clientHeight: 700 } : null) })
    const setViewport = vi.fn()
    // The whole drawing is far bigger than the phone canvas; the block named is a small one at its edge.
    const flow = {
      getNodes: () => ['api', 'db'].map((id) => ({ id })),
      getNodesBounds: (ids: string[]) => (ids.length === 1 ? { x: 1500, y: 200, width: 200, height: 64 } : { x: 0, y: 0, width: 4000, height: 2600 }),
      setViewport,
    } as unknown as ReactFlowInstance

    fitLinkedBlock(flow, 'api')

    const [{ x, y, zoom }] = setViewport.mock.calls[0]!
    expect(x + 1500 * zoom).toBeGreaterThanOrEqual(80 - 1)
    expect(x + 1700 * zoom).toBeLessThanOrEqual(390 - 80 + 1)
    expect(y + 200 * zoom).toBeGreaterThanOrEqual(80 - 1)
    expect(y + 264 * zoom).toBeLessThanOrEqual(700 - 80 + 1)
    expect(zoom).toBeLessThanOrEqual(1)
  })
})

describe('checking whether the whole diagram lies inside the canvas', () => {
  afterEach(() => vi.unstubAllGlobals())

  const canvasWith = (size: { w: number; h: number } | null, nodes: string[], bounds: { x: number; y: number; width: number; height: number }, current = { x: 0, y: 0, zoom: 0.6 }) => {
    vi.stubGlobal('document', { querySelector: (selector: string) => (selector === '.react-flow' && size ? { clientWidth: size.w, clientHeight: size.h } : null) })
    return {
      getNodes: () => nodes.map((id) => ({ id })),
      getNodesBounds: () => bounds,
      getViewport: () => current,
    } as unknown as ReactFlowInstance
  }

  it('is true when every block sits inside the canvas edges even without fit padding', () => {
    // 2272 wide at 0.6 is 1363.2px, inside a 1440px canvas (31.2px inset left), though fitZoomOfWhole with 80px padding is below 0.6.
    const flow = canvasWith({ w: 1440, h: 773 }, ['a', 'b'], { x: 0, y: 0, width: 2272, height: 420 }, { x: 31.2, y: 260.8, zoom: 0.6 })
    expect(diagramWhollyInView(flow)).toBe(true)
  })

  it('is false when a block reaches past a canvas edge at the current viewport', () => {
    const flow = canvasWith({ w: 1176, h: 773 }, ['a', 'b'], { x: 0, y: 0, width: 2272, height: 420 }, { x: -12, y: 187.3, zoom: 0.6 })
    expect(diagramWhollyInView(flow)).toBe(false)
  })

  it('checks the explicit viewport passed from a completed move rather than a stale one', () => {
    const flow = canvasWith({ w: 1176, h: 773 }, ['a', 'b'], { x: 0, y: 0, width: 2272, height: 420 }, { x: -12, y: 187.3, zoom: 0.6 })
    expect(diagramWhollyInView(flow, { x: 74, y: 216, zoom: 0.45 })).toBe(true)
  })

  it('is true when there is no canvas element or nothing is drawn', () => {
    expect(diagramWhollyInView(canvasWith(null, ['a'], { x: 0, y: 0, width: 2272, height: 420 }))).toBe(true)
    expect(diagramWhollyInView(canvasWith({ w: 1176, h: 773 }, [], { x: 0, y: 0, width: 0, height: 0 }))).toBe(true)
  })
})
