import { afterEach, expect, it, vi } from 'vitest'
import { keepDialogFocus } from './keepDialogFocus.ts'

afterEach(() => vi.unstubAllGlobals())

it.each([
  ['moves the focus to the dialog when the part that has it goes away', true, 1],
  ['leaves the focus alone when it is somewhere else', false, 0],
])('%s', (_name, isInside, moves) => {
  const focus = vi.fn()
  const part = { contains: () => isInside, closest: (selector: string) => (selector === '[role="dialog"]' ? { focus } : null) }
  vi.stubGlobal('document', { activeElement: {} })
  const onGone = keepDialogFocus(part as unknown as HTMLElement)
  expect(focus).not.toHaveBeenCalled()
  onGone?.()
  expect(focus).toHaveBeenCalledTimes(moves)
})
