/**
 * Returns the index a key moves to in a row of `count` tabs or menu items, or undefined when the key moves nothing.
 * `back` and `on` are the two arrow keys that walk the row, which goes round at both ends. Home and End jump.
 */
export function movedIndex(key: string, index: number, count: number, [back, on]: readonly [back: string, on: string]): number | undefined {
  if (count === 0) return undefined
  if (key === 'Home') return 0
  if (key === 'End') return count - 1
  if (key === on) return (index + 1) % count
  if (key === back) return (index <= 0 ? count : index) - 1
  return undefined
}

/** The arrow keys of a row of tabs. */
export const TAB_ARROWS = ['ArrowLeft', 'ArrowRight'] as const

/** The arrow keys of a menu. */
export const MENU_ARROWS = ['ArrowUp', 'ArrowDown'] as const
