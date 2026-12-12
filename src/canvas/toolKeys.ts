import type { Tool } from '../state/ui.ts'

/*
 * How a tool is chosen with the keyboard, and how to tell that from the first letter of a name.
 *
 * A letter on its own always searches for a block, so a tool is chosen with Shift and a letter.
 * Someone typing a name with a capital, as the B of "BigQuery", presses Shift for its first letter
 * only. So a tool key is held for a moment: when a letter follows at once, the tool stays as it was
 * and the search opens with both letters. Anything else means the tool.
 */

/** The letter, pressed with Shift, that chooses each tool. */
export const TOOL_KEYS: Readonly<Record<string, Tool>> = { v: 'select', h: 'hand', l: 'connect', b: 'box' }

/** How a tool's key is written, in the status line and in the help sheet. */
export function toolShortcut(tool: Tool): string {
  const letter = Object.keys(TOOL_KEYS).find((key) => TOOL_KEYS[key] === tool)
  return `Shift+${letter?.toUpperCase()}`
}

/** How long after a tool key the next character still counts as part of a word being typed. The first two letters of a word come 150 to 300 ms apart. */
export const TYPING_GAP = 500

/** A tool key that was pressed with Shift and is being held, to see whether a word is being typed. */
export type HeldTool = { tool: Tool; letter: string; at: number }

/** A character that a name could go on with. A name does not go on with a zoom key. */
const PART_OF_A_NAME = /^[a-z2-9]$/i

/**
 * What the key pressed while a tool key is held means: the rest of a word typed with a capital,
 * which opens the search; another tool key, which takes this one's place; or anything else, which
 * commits the tool.
 */
export function keyWhileHeld(key: string, shift: boolean, at: number, held: HeldTool, command = false): 'word' | 'tool' | 'commit' {
  if (command || at - held.at > TYPING_GAP) return 'commit'
  if (shift && TOOL_KEYS[key.toLowerCase()] !== undefined) return 'tool'
  return PART_OF_A_NAME.test(key) ? 'word' : 'commit'
}
