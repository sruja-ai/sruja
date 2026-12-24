import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { focusBefore } from './sheetOpener.ts'
import type { SheetOpener } from './sheetOpener.ts'

class Target {
  inside: Target[] = []
  contains(other: Target) { return other === this || this.inside.includes(other) }
}
const element = () => new Target() as unknown as HTMLElement
const body = element()
const more = element()
const focusOn = (activeElement: HTMLElement | null) => vi.stubGlobal('document', { body, activeElement })

beforeEach(() => vi.stubGlobal('HTMLElement', Target))
afterEach(() => vi.unstubAllGlobals())

it('gives the loaded sheet the opener that the loading dialog found, when a press left nothing focused', () => {
  const opener: SheetOpener = { current: null }
  focusOn(more)
  expect(focusBefore(element(), opener)).toBe(more)
  focusOn(body)
  expect(focusBefore(element(), opener)).toBe(more)
  focusOn(null)
  expect(focusBefore(element(), opener)).toBe(more)
})

it('does not take what a press focused inside the new card for its opener', () => {
  const field = element()
  const card = Object.assign(new Target(), { inside: [field] }) as unknown as HTMLElement
  focusOn(field)
  expect(focusBefore(card, { current: more })).toBe(more)
})

it('goes back to the control that opened a second dialog from the sheet, and keeps the opener of the sheet', () => {
  const opener: SheetOpener = { current: more }
  const choose = element()
  focusOn(choose)
  expect(focusBefore(element(), opener)).toBe(choose)
  expect(opener.current).toBe(more)
})

it('uses what is focused where the dialog is not part of a sheet that loads', () => {
  focusOn(more)
  expect(focusBefore(element(), null)).toBe(more)
  focusOn(body)
  expect(focusBefore(element(), null)).toBe(body)
})
