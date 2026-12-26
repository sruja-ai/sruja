import { describe, expect, it } from 'vitest'
import { MARK_SIZE, markAsideOf, markScale, markScaleWithin } from './markSize.ts'
import type { BadgeReach } from './routing.ts'

// A badge's reach as markAsideOf takes it: where its middle stands from the block's right edge,
// with the badge's own half-width each way of there.
const reach = (middle: number): BadgeReach => ({ left: middle - 9, right: middle + 9 })

describe('markScale', () => {
  it('leaves the mark as it is from 75% zoom up, where it already looks 15 pixels wide', () => {
    expect(markScale(0.75)).toBe(1)
    expect(markScale(1)).toBe(1)
    expect(markScale(2)).toBe(1)
  })

  it('draws it larger than the canvas would below that, in proportion, so it still looks 15 pixels wide however far out the canvas is', () => {
    expect(markScale(0.5)).toBeCloseTo(1.5)
    expect(markScale(0.25)).toBeCloseTo(3)
  })
})

describe('markAsideOf', () => {
  it('leaves the mark where the styles put it when no badge stands in the band the mark is drawn in', () => {
    expect(markAsideOf([], 140, false, 2.8)).toBeUndefined()
    // A badge far from the corner is not in the mark's way.
    expect(markAsideOf([reach(70)], 140, false, 1)).toBeUndefined()
  })

  it('keeps room for the count when avoiding a badge at low zoom', () => {
    const span = 38
    const scale = markScaleWithin(0.1, 400, 140, span)
    expect(span * scale).toBeCloseTo(56)
    expect(markAsideOf([reach(65)], 140, false, scale, span)).toBeCloseTo(65 + 9 + 4 + 10 * (scale - 1))
  })

  it('steps the mark left of a badge that stands where the mark hangs', () => {
    // A 140-wide block at a quarter zoom, its mark drawn 2.8×: 56 canvas units across, its right
    // edge 12 in from the block's right edge. A badge's middle stands 70 from the right edge. The
    // mark steps so its drawn right edge stands half a badge and a word's step past the badge's
    // middle, and the box sits scale−1 halves further out than the drawn edge it keeps.
    expect(markAsideOf([reach(70)], 140, false, 2.8)).toBeCloseTo(70 + 9 + 4 - 10 + 10 * 2.8)
    // The step is measured from the drawn edge, so at 100% the box moves just that much — there
    // the mark is drawn 20 across, and a badge 30 in from the right edge is in its way.
    expect(markAsideOf([reach(30)], 140, false, 1)).toBeCloseTo(30 + 9 + 4 - 10 + 10)
  })

  it('steps past the lock chip’s standing step where the block is locked, and keeps within the block', () => {
    // Locked, the mark's drawn right edge stands 40 in; a badge 45 in from the right edge is in
    // its way all the same, and the step is taken from the badge, not from the chip's.
    expect(markAsideOf([reach(45)], 140, true, 1)).toBeCloseTo(45 + 9 + 4 - 10 + 10)
    // A very narrow block keeps the mark's box inside it.
    expect(markAsideOf([reach(20)], 30, false, 1)).toBe(30 - 20)
  })

  it('keeps the moved mark off a badge its standing span did not cover', () => {
    // A 300-wide block at scale 1.5: the standing span covers the badge 12 in from the right
    // edge, and the step it asks moves the mark onto the badge 54 in, which the standing span
    // did not reach. The step is taken past that one as well.
    expect(markAsideOf([reach(12), reach(54)], 300, false, 1.5)).toBeCloseTo(54 + 9 + 4 - 10 + 10 * 1.5)
  })

  it('keeps the drawn mark inside the block, however large it is drawn', () => {
    // A locked 140-wide block at a far-out zoom draws its mark 2.8×: the step a badge 100 in
    // from the right edge asks for does not fit, and the mark is kept within the block instead of
    // hanging off its far edge.
    expect(markAsideOf([reach(100)], 140, true, 2.8)).toBe(140 - 10 - 10 * 2.8)
  })
})

describe('markScaleWithin', () => {
  it('is markScale where the drawn mark fits in the block it sits on', () => {
    // At half zoom the mark is drawn 1.5×, 30 canvas units across, and two fifths of an 80-tall,
    // 140-wide block is 32 and 56.
    expect(markScaleWithin(0.5, 80, 140)).toBeCloseTo(markScale(0.5))
    expect(markScaleWithin(1, 80, 140)).toBe(1)
  })

  it('never draws the mark larger in canvas units than a share of the block it sits on, so it cannot swallow the block however far out the canvas is', () => {
    // A 64-tall block holds a mark of two fifths of it, whatever the zoom asks for.
    expect(MARK_SIZE * markScaleWithin(0.34, 64, 200)).toBeCloseTo(64 * 2 / 5)
    expect(MARK_SIZE * markScaleWithin(0.25, 64, 200)).toBeCloseTo(64 * 2 / 5)
  })

  it('never draws the mark wider in canvas units than a share of a narrow block, however tall it is', () => {
    // A 140-wide block holds a mark 56 units wide, even at a zoom that would draw it 150 wide.
    expect(MARK_SIZE * markScaleWithin(0.1, 400, 140)).toBeCloseTo(140 * 2 / 5)
    expect(markScaleWithin(0.1, 400, 140)).toBeCloseTo(2.8)
  })

  it('never draws the mark smaller than the canvas would', () => {
    expect(markScaleWithin(1, 8, 8)).toBe(1)
    expect(markScaleWithin(2, 8, 8)).toBe(1)
  })
})

