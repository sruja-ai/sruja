import { describe, expect, it } from 'vitest'
import { SHORTCUTS } from '../panels/shortcuts.ts'
import type { Tool } from '../state/ui.ts'
import { TYPING_GAP, TOOL_KEYS, arrowsAreFor, keyWhileHeld, shiftCountsFor, toolShortcut } from './toolKeys.ts'

const TOOLS = ['select', 'hand', 'connect', 'box'] as const satisfies readonly Tool[]

describe('the keys that choose a tool', () => {
  it('are letters pressed with Shift, one for each tool, so that a letter on its own can always search for a block', () => {
    expect(TOOL_KEYS).toEqual({ v: 'select', h: 'hand', l: 'connect', b: 'box' })
    expect(TOOLS.map((tool) => toolShortcut(tool))).toEqual(['Shift+V', 'Shift+H', 'Shift+L', 'Shift+B'])
  })

  it('are the keys the help sheet lists for the tools, so the two cannot drift apart', () => {
    const tools = SHORTCUTS.find((group) => group.title === 'Tools')?.items ?? []

    expect(tools.map((shortcut) => shortcut.chords)).toEqual(TOOLS.map((tool) => [toolShortcut(tool).split('+')]))
  })
})

describe('a key pressed while a tool key is held', () => {
  // Shift and B were pressed a moment ago, for the box tool or for the B of "BigQuery".
  const held = { tool: 'box' as const, letter: 'B', at: 1000 }

  it('is the rest of a word typed with a capital, when a letter follows at once', () => {
    expect(keyWhileHeld('i', false, 1100, held)).toBe('word')
    // Both letters with Shift held, as for an acronym.
    expect(keyWhileHeld('I', true, 1100, held)).toBe('word')
    // A tool letter without Shift is a letter of the word, such as the l of "Blob storage": a letter on its own always searches.
    expect(keyWhileHeld('l', false, 1100, held)).toBe('word')
    expect(keyWhileHeld('2', false, 1100, held)).toBe('word')
  })

  it('is another tool, when it is a tool key with Shift', () => {
    expect(keyWhileHeld('L', true, 1100, held)).toBe('tool')
  })

  it('commits the tool, when the key is anything else, comes too late, or has a command key with it', () => {
    expect(keyWhileHeld('Escape', false, 1100, held)).toBe('commit')
    // A slash starts a search of its own, and the zoom keys stay the zoom keys.
    expect(keyWhileHeld('/', true, 1100, held)).toBe('commit')
    expect(keyWhileHeld('0', false, 1100, held)).toBe('commit')
    expect(keyWhileHeld(' ', false, 1100, held)).toBe('commit')
    expect(keyWhileHeld('c', false, 1100, held, true)).toBe('commit')
    expect(keyWhileHeld('i', false, 1000 + TYPING_GAP, held)).toBe('word')
    expect(keyWhileHeld('i', false, 1000 + TYPING_GAP + 1, held)).toBe('commit')
  })
})

// Found by hand: the help sheet says "+" zooms in, and on most keyboards that is Shift and the equal key. Since 12 December
// the key was read with its Shift, as the start of a name is, and a quick add opened seeded with "+".
describe('a key pressed with Shift', () => {
  it('is read as the zoom key it is when it is a plus or an underscore, which come with Shift on a keyboard that has them on the equal key and on the hyphen key', () => {
    expect(shiftCountsFor('+')).toBe(false)
    expect(shiftCountsFor('_')).toBe(false)
  })

  it('is read with its Shift for every other character: a letter chooses a tool or starts a name, and any other character starts a name', () => {
    for (const key of ['L', 'B', 'H', 'V', 'A', 'Z', 'Ä', '5', '/', '!', ' ', 'Enter']) expect(shiftCountsFor(key), key).toBe(true)
  })
})

describe('an arrow key pressed with something focused', () => {
  /** What is focused, by what it is inside, as the question is asked of it. */
  const focusedIn = (inside: string | null) => ({ closest: (selectors: string) => (inside !== null && selectors.includes(inside) ? {} : null) })

  it('is for a tab, a menu item, a radio or an option, each of which moves with it', () => {
    for (const role of ['[role="tab"]', '[role="menuitem"]', '[role="radio"]', '[role="option"]']) {
      expect(arrowsAreFor(focusedIn(role)), role).toBe(true)
    }
  })

  it("is for the canvas on anything else, as a block or a button is, and with nothing focused", () => {
    expect(arrowsAreFor(focusedIn('.react-flow__node'))).toBe(false)
    expect(arrowsAreFor(focusedIn('button'))).toBe(false)
    expect(arrowsAreFor(focusedIn(null))).toBe(false)
    expect(arrowsAreFor(null)).toBe(false)
  })
})
