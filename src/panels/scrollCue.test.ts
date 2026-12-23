import { afterEach, describe, expect, it, vi } from 'vitest'
import { showFocusedControl } from './scrollCue.ts'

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
