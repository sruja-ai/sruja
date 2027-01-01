import { afterEach, expect, it, vi } from 'vitest'
import { headStand } from './overlays.ts'

afterEach(() => vi.unstubAllGlobals())

it('reserves space below Add for a fitted portrait frame without shrinking the landscape canvas', () => {
  const add = { getBoundingClientRect: () => ({ top: 270, height: 44, left: 16, width: 75 }) }
  const canvas = {
    clientWidth: 390, clientHeight: 486,
    getBoundingClientRect: () => ({ top: 254, left: 0 }),
    querySelector: (selector: string) => selector.endsWith('.canvas-add') ? add : null,
  }
  vi.stubGlobal('document', { querySelector: () => canvas })
  expect(headStand()).toBe(72)
  canvas.clientWidth = 844
  expect(headStand()).toBe(0)
})
