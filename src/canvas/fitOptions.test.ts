import { describe, expect, it } from 'vitest'
import { buttonFitOptions, firstFitOptions, READABLE_FIT } from './focus.ts'

/*
 * The fit a diagram gets when it has never been seen: labels stay readable, so the fit has a floor
 * of 0.6 under it and a ceiling of 1 over it. A talk keeps its own room, as it always has.
 */

describe('the first fit of a diagram', () => {
  it('keeps labels readable: at least the readable fit, at most 1', () => {
    const options = firstFitOptions(false)
    expect(options.minZoom).toBe(READABLE_FIT)
    expect(options.maxZoom).toBe(1)
  })

  it('leaves the talk its own room, with no floor of its own', () => {
    const options = firstFitOptions(true)
    expect(options.minZoom).toBeUndefined()
    expect(options.maxZoom).toBe(1)
  })

  it('has no floor on a phone, where 0.6 would crop the drawing rather than show it whole', () => {
    expect(firstFitOptions(false, true)).toEqual({ padding: 80, maxZoom: 1, minZoom: 0 })
    // The room a fit leaves is still asked for: the key, the small map and the controls stand on a phone too.
    expect(firstFitOptions(false, true).padding).toBe(80)
  })
})

/*
 * The fit of the canvas's own Fit View button: the whole of the diagram at whatever zoom shows it, where the
 * canvas library floored its own fit at the 20 per cent the hand can zoom to, and clipped a wide diagram on a
 * phone-sized canvas to the middle part of itself.
 */

describe('the fit of the Fit View button', () => {
  it('has the usual room, a ceiling of 1, and the floor of a fit of the whole diagram: none', () => {
    expect(buttonFitOptions(false)).toEqual({ padding: 80, maxZoom: 1, minZoom: 0 })
  })

  it('leaves the talk its own room while a talk is on, with no floor of its own', () => {
    const options = buttonFitOptions(true)
    expect(options.minZoom).toBeUndefined()
    expect(options.maxZoom).toBe(1)
  })
})
