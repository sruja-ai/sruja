import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ReactFlowInstance } from '@xyflow/react'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { fitWhole, followFromOpening, inCanvas, keepWhole, putViewBack, revealTarget, roomAtTheFoot, roomAtTheSide, roomForWindow, shiftToShow, showBlock, standAtTheSide, standOf } from './focus.ts'

/*
 * The room a fit leaves at the foot of the canvas, and how far the view moves to show a block that
 * was added off screen. Both are worked out from boxes, so both are checked with boxes.
 */

describe('room at the foot of the canvas', () => {
  it('is as high as the tallest thing standing there, with a gap above it', () => {
    // A canvas 822 tall, with the small map's top 696 down it, and the legend's 760.
    expect(standOf(822, { x: 733, y: 696, w: 152, h: 104 })).toBe(138)
    expect(standOf(822, { x: 72, y: 760, w: 300, h: 50 })).toBe(74)
  })

  it('is nothing while nothing stands there, or while what stands there takes no room', () => {
    expect(standOf(822, null)).toBe(0)
    expect(standOf(822, { x: 733, y: 696, w: 0, h: 0 })).toBe(0)
  })

  it('widens the room along the bottom of a fit to what stands there, and leaves every other side as given', () => {
    expect(roomAtTheFoot(80, 138)).toEqual({ top: 80, right: 80, bottom: 138, left: 80 })
    expect(roomAtTheFoot({ top: 64, right: 80, bottom: 60, left: 80 }, 138)).toEqual({ top: 64, right: 80, bottom: 138, left: 80 })
  })

  it('leaves the room as given while nothing stands at the foot, or while more is left already', () => {
    expect(roomAtTheFoot(80, 0)).toBe(80)
    expect(roomAtTheFoot(80, 60)).toBe(80)
    expect(roomAtTheFoot({ top: 64, right: 80, bottom: 260, left: 80 }, 138)).toEqual({ top: 64, right: 80, bottom: 260, left: 80 })
    expect(roomAtTheFoot(undefined, 138)).toBeUndefined()
  })

  it('trims the side margins on a phone-sized window so the diagram is not shrunk to a postage stamp', () => {
    expect(roomForWindow(80, false)).toBe(80)
    expect(roomForWindow(80, true)).toEqual({ top: 56, right: 16, bottom: 24, left: 16 })
    // What stands at the foot of the canvas is still given room above it.
    expect(roomAtTheFoot(roomForWindow(80, true), 74)).toEqual({ top: 56, right: 16, bottom: 74, left: 16 })
  })
})

describe('room at the side of the canvas', () => {
  // A window 751 across floats the review panel over the right of the canvas: 288 of it, from 463 in.
  const panel = { x: 463, y: 0, w: 288, h: 715 }

  it('is as wide as the panel floating there, with a gap inside it', () => {
    expect(standAtTheSide(751, panel)).toBe(300)
  })

  it('is nothing while nothing floats there, or while what floats there takes no room', () => {
    expect(standAtTheSide(751, null)).toBe(0)
    expect(standAtTheSide(751, { x: 463, y: 0, w: 0, h: 0 })).toBe(0)
  })

  it('widens the room along the right of a fit to what floats there, and leaves every other side as given', () => {
    expect(roomAtTheSide(80, 300)).toEqual({ top: 80, right: 300, bottom: 80, left: 80 })
    expect(roomAtTheSide({ top: 64, right: 80, bottom: 260, left: 80 }, 300)).toEqual({ top: 64, right: 300, bottom: 260, left: 80 })
    // More room than that left already is left as it is, and nothing said of nothing there.
    expect(roomAtTheSide({ top: 64, right: 400, bottom: 260, left: 80 }, 300)).toEqual({ top: 64, right: 400, bottom: 260, left: 80 })
    expect(roomAtTheSide(80, 0)).toBe(80)
    expect(roomAtTheSide(undefined, 300)).toBeUndefined()
  })

  it('holds a pan inside the part of the canvas the floating panel leaves on show', () => {
    // The same canvas and block as above, with the panel's room taken off the width a pan keeps to:
    // a block past 751 - 300 - 80 = 371 is brought back in from there, not from the covered edge.
    expect(shiftToShow({ x: 500, y: 300, w: 200, h: 64 }, { w: 751 - 300, h: 715 }, 80)).toEqual({ x: -329, y: 0 })
  })
})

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
