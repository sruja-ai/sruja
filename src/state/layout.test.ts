import { afterEach, describe, expect, it, vi } from 'vitest'
import { noRoomForPanels } from './layout.ts'

afterEach(() => vi.unstubAllGlobals())

// The window, as far as the layout asks of it: whether it is too narrow for both panels.
function windowNarrow(narrow: boolean) {
  vi.stubGlobal('window', { matchMedia: () => ({ matches: narrow }) })
}

describe('whether the window has room for both panels', () => {
  it('is asked of the window each time, and not once: start-up reads it when the saved diagram has come in', () => {
    windowNarrow(false)
    expect(noRoomForPanels()).toBe(false)

    // The window was made narrower in the meantime.
    windowNarrow(true)
    expect(noRoomForPanels()).toBe(true)
  })
})
