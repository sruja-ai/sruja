import { expect, it } from 'vitest'
import { MENU_ARROWS, TAB_ARROWS, movedIndex } from './movedIndex.ts'

it('walks a row with its own arrow keys, goes round at both ends, and jumps with Home and End', () => {
  const from = (index: number, keys: readonly string[]) => keys.map((key) => movedIndex(key, index, 3, TAB_ARROWS))

  expect(from(0, ['ArrowRight', 'ArrowLeft', 'Home', 'End'])).toEqual([1, 2, 0, 2])
  expect(from(2, ['ArrowRight', 'ArrowLeft', 'Home', 'End'])).toEqual([0, 1, 0, 2])
  expect(from(1, ['ArrowDown', 'ArrowUp', 'Enter', 'Tab'])).toEqual([undefined, undefined, undefined, undefined])
  expect(movedIndex('ArrowDown', 1, 3, MENU_ARROWS)).toBe(2)
})

it('starts at an end when nothing in the row has the focus, and moves nothing in an empty row', () => {
  expect([movedIndex('ArrowDown', -1, 3, MENU_ARROWS), movedIndex('ArrowUp', -1, 3, MENU_ARROWS)]).toEqual([0, 2])
  expect(movedIndex('End', -1, 0, MENU_ARROWS)).toBeUndefined()
})
