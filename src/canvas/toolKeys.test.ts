import { describe, expect, it } from 'vitest'
import { SHORTCUTS } from '../panels/shortcuts.ts'
import type { Tool } from '../state/ui.ts'
import { TYPING_GAP, TOOL_KEYS, keyWhileHeld, toolShortcut } from './toolKeys.ts'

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
