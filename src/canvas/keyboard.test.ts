import { describe, expect, it } from 'vitest'

/*
 * What a key does on the canvas is decided in a handler that needs a page to be pressed in. Its source is read instead,
 * as the canvas's other chrome is, for what a person would otherwise only find out by pressing the key.
 */

// Read at build time, so this test needs nothing from the file system.
const [keys] = Object.values(import.meta.glob<string>('./keyboard.ts', { eager: true, query: '?raw', import: 'default' }))

describe('what a key does on the canvas', () => {
  // Found by hand: the help sheet says "+" zooms in, and with Shift held the key was taken for the start of a name.
  it('reads a zoom key as one, with Shift held or without, before it looks for a tool key or the start of a name', () => {
    expect(keys).toMatch(/if \(event\.shiftKey && shiftCountsFor\(key\)\) \{/)
  })
})
