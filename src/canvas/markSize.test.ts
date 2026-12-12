import { describe, expect, it } from 'vitest'
import { markScale } from './markSize.ts'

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
