import { expect, it, vi } from 'vitest'
import { initial, key, savedWidth, sidebarWidth } from './diagramSidebarState.ts'

it('keeps the preferred desktop width within the usable range', () => {
  expect([239, 240, 291.8, 360, 361, NaN].map(sidebarWidth)).toEqual([240, 240, 292, 360, 360, 264])
  const getItem = vi.fn().mockReturnValueOnce('318').mockReturnValueOnce(null).mockImplementation(() => { throw Error('unavailable') })
  vi.stubGlobal('localStorage', { getItem })
  try {
    expect(savedWidth()).toBe(318)
    expect(getItem).toHaveBeenCalledWith(key)
    expect(savedWidth()).toBe(initial)
    expect(savedWidth()).toBe(initial)
  } finally {
    vi.unstubAllGlobals()
  }
})
