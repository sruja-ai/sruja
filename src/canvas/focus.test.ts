import { describe, expect, it, vi } from 'vitest'
import type { ReactFlowInstance } from '@xyflow/react'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { revealTarget, roomAtTheFoot, shiftToShow, standOf } from './focus.ts'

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
