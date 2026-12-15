import type { Tool } from '../state/ui.ts'

/*
 * How a tool is chosen with the keyboard, and how to tell that from the first letter of a name.
 *
 * A letter on its own always searches for a block, so a tool is chosen with Shift and a letter.
 * Someone typing a name with a capital, as the B of "BigQuery", presses Shift for its first letter
 * only. So a tool key is held for a moment: when a letter follows at once, the tool stays as it was
 * and the search opens with both letters. Anything else means the tool.
 *
 * Last, whose key an arrow key is: the canvas's, which moves what is chosen, or that of the control focused.
 */

/** The letter, pressed with Shift, that chooses each tool. */
export const TOOL_KEYS: Readonly<Record<string, Tool>> = { v: 'select', h: 'hand', l: 'connect', b: 'box' }

/**
 * The letter, pressed with Shift, that is a way through the system rather than a tool (spec 19,
 * N.2b): U goes up a level, M shows or hides the map. Each is held for the same moment as a tool
 * key, so a name typed with a capital still becomes a word and not a move.
 */
export const WAY_KEYS = { u: 'up', m: 'map' } as const
export type Way = (typeof WAY_KEYS)[keyof typeof WAY_KEYS]

/** How a tool's key is written, in the status line and in the help sheet. */
export function toolShortcut(tool: Tool): string {
  const letter = Object.keys(TOOL_KEYS).find((key) => TOOL_KEYS[key] === tool)
  return `Shift+${letter?.toUpperCase()}`
}

/** How long after a tool key the next character still counts as part of a word being typed. The first two letters of a word come 150 to 300 ms apart. */
export const TYPING_GAP = 500

/** A tool key that was pressed with Shift and is being held, to see whether a word is being typed. */
export type HeldTool = { tool?: Tool; way?: Way; letter: string; at: number }

/** A character that a name could go on with. A name does not go on with a zoom key. */
const PART_OF_A_NAME = /^[a-z2-9]$/i

/**
 * What the key pressed while a tool key is held means: the rest of a word typed with a capital,
 * which opens the search; another tool key, which takes this one's place; or anything else, which
 * commits the tool.
 */
export function keyWhileHeld(key: string, shift: boolean, at: number, held: HeldTool, command = false): 'word' | 'tool' | 'commit' {
  if (command || at - held.at > TYPING_GAP) return 'commit'
  if (shift && (TOOL_KEYS[key.toLowerCase()] !== undefined || WAY_KEYS[key.toLowerCase() as keyof typeof WAY_KEYS] !== undefined)) return 'tool'
  return PART_OF_A_NAME.test(key) ? 'word' : 'commit'
}

/**
 * Whether Shift counts for a key pressed with it. For a letter it does: with Shift a letter chooses a tool, or starts a
 * name with a capital. For a zoom key it does not, for the key is the same with Shift as without: on a keyboard with the
 * plus on the equal key, "+" is Shift and that key, and the help sheet says that "+" zooms in. So it goes on to be read
 * as the zoom key it is, as "_" does.
 */
export function shiftCountsFor(key: string): boolean {
  return key !== '+' && key !== '_'
}

/** The controls that move with the arrow keys themselves: a tab goes to the next tab, a menu item to the next row. */
const MOVED_WITH_ARROWS = '[role="tab"], [role="menuitem"], [role="radio"], [role="option"]'

/** The least of a focused element that is needed here: what it is inside. A stand-in with the same call can be given. */
export type Focused = { closest(selectors: string): unknown }

/**
 * Whether an arrow key pressed with this focused is for it and not for the canvas. The canvas moves what is chosen
 * with the arrow keys wherever the focus is, and sees each key before anything else does. Until 12 December it took
 * the key from a tab as well, so with a block chosen the tabs of the right panel could not be moved between, the block
 * moved instead, and since only the tab that is open is a stop for Tab, the others could not be reached at all.
 */
export function arrowsAreFor(focused: Focused | null): boolean {
  return focused?.closest(MOVED_WITH_ARROWS) != null
}
