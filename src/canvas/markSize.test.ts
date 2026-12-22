import { describe, expect, it } from 'vitest'
import { MARK_SIZE, markScale, markScaleWithin } from './markSize.ts'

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

