import { afterEach, describe, expect, it, vi } from 'vitest'
import { horizontalScrollEdgesOf, showFocusedControl } from './scrollCue.ts'

class FakeElement {
  readonly focusVisible: boolean
  readonly scrollIntoView = vi.fn()
  constructor(focusVisible: boolean) {
    this.focusVisible = focusVisible
  }
  matches = (selector: string) => selector === ':focus-visible' && this.focusVisible
}

afterEach(() => vi.unstubAllGlobals())

describe('a control focused in a list with faded edges', () => {
  it.each([
    ['is brought wholly into view by the keyboard', true, 1],
    ['stays where it is under a pointer', false, 0],
  ])('%s', (_name, focusVisible, times) => {
    vi.stubGlobal('Element', FakeElement)
    const control = new FakeElement(focusVisible)
    showFocusedControl({ target: control as unknown as Element })
    expect(control.scrollIntoView).toHaveBeenCalledTimes(times)
    if (times > 0) expect(control.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' })
  })
})

describe('horizontal scroll edge detection', () => {
  it('reports overflow on neither, right, both, or left edges', () => {
    expect(horizontalScrollEdgesOf({ scrollLeft: 0, clientWidth: 600, scrollWidth: 600 })).toEqual({ left: false, right: false })
    expect(horizontalScrollEdgesOf({ scrollLeft: 0, clientWidth: 358, scrollWidth: 576 })).toEqual({ left: false, right: true })
    expect(horizontalScrollEdgesOf({ scrollLeft: 80, clientWidth: 358, scrollWidth: 576 })).toEqual({ left: true, right: true })
    expect(horizontalScrollEdgesOf({ scrollLeft: 218, clientWidth: 358, scrollWidth: 576 })).toEqual({ left: true, right: false })
  })
})
