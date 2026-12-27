import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { focusNextFrame } from './focusNextFrame.ts'

const body = {}
const button = {}
const field = {}
const page: { body: object; activeElement: object | null } = { body, activeElement: button }
let frame: () => void = () => undefined
const focus = vi.fn()
const target = () => ({ focus }) as unknown as HTMLElement

beforeEach(() => {
  focus.mockClear()
  page.activeElement = button
  vi.stubGlobal('document', page)
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => { frame = run })
})
afterEach(() => vi.unstubAllGlobals())

it('moves focus when it is still on the button that asked', () => {
  focusNextFrame(target)
  expect(focus).not.toHaveBeenCalled()
  frame()
  expect(focus).toHaveBeenCalledOnce()
})

it.each([['the page', body], ['nothing', null]])('moves focus when it was left on %s', (_, left) => {
  focusNextFrame(target)
  page.activeElement = left
  frame()
  expect(focus).toHaveBeenCalledOnce()
})

it('leaves focus in a field entered before the next frame', () => {
  focusNextFrame(target)
  page.activeElement = field
  frame()
  expect(focus).not.toHaveBeenCalled()
})
