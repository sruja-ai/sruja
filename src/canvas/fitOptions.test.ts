import { describe, expect, it } from 'vitest'
import { firstFitOptions } from './focus.ts'

/*
 * The fit a diagram gets when it has never been seen: labels stay readable, so the fit has a floor
 * of 0.6 under it and a ceiling of 1 over it. A talk keeps its own room, as it always has.
 */

describe('the first fit of a diagram', () => {
  it('keeps labels readable: at least 0.6, at most 1', () => {
    const options = firstFitOptions(false)
    expect(options.minZoom).toBe(0.6)
    expect(options.maxZoom).toBe(1)
  })

  it('leaves the talk its own room, with no floor of its own', () => {
    const options = firstFitOptions(true)
    expect(options.minZoom).toBeUndefined()
    expect(options.maxZoom).toBe(1)
  })
})
