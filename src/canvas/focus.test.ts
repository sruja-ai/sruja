import { describe, expect, it } from 'vitest'
import { roomAtTheFoot, shiftToShow, standOf } from './focus.ts'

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

  it('lifts the block clear of what stands at the foot of the canvas, once it has moved sideways', () => {
    // Moved in from the right, the block lies from 620 to 820, which is over the map: its bottom, at 704, goes 12 above the map's top.
    expect(shiftToShow(block(740, 640), size, 80, [map])).toEqual({ x: -120, y: -20 })
    // Clear of the map across the canvas, it has only the edge of the canvas to keep away from.
    expect(shiftToShow(block(300, 700), size, 80, [map])).toEqual({ x: 0, y: -22 })
  })
})
