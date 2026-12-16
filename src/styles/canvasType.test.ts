import { describe, expect, it } from 'vitest'
import { WORDS } from '../canvas/routing.ts'
import { BLOCK_TEXT } from '../model/blockText.ts'
import { GROUP_NAME_SIZE } from '../model/groups.ts'
import { NOTE_TEXT } from '../model/notes.ts'

/*
 * The words on the canvas are measured before they are drawn: a block is made tall enough for its
 * lines, a connection's line is cut away under its words, and a group's name is broken to fit its
 * top edge. The measurement is done in the model and in the router, in numbers; the drawing is done
 * by the style sheets, in tokens. If the two drift apart, a block is drawn with words it was not
 * made tall for. This holds them together.
 */

// Both sheets, as text. Read at build time, so this test needs nothing from the file system.
const sheets = import.meta.glob<string>(['./tokens.css', '../canvas/nodes.css', '../canvas/tools.css', '../canvas/present.css'], {
  eager: true,
  query: '?raw',
  import: 'default',
})
const sheet = (file: string) => Object.entries(sheets).find(([path]) => path.endsWith(file))?.[1] ?? ''
/** The canvas's three sheets, as the page reads them: in the order the page loads them. */
const canvas = ['nodes.css', 'tools.css', 'present.css'].map(sheet).join('\n')

/** The size a token is set to in tokens.css, in pixels. */
const sizeOf = (token: string): number => Number(sheet('tokens.css').match(new RegExp(`${token}:\\s*([\\d.]+)px`))?.[1])

/** The one token a rule in canvas.css sets its font size from. */
const sizeTokenOf = (selector: string): string | null => canvas.match(new RegExp(`${selector}\\s*\\{[^}]*font-size:\\s*var\\((--[\\w-]+)\\)`))?.[1] ?? null

describe('the type on the canvas', () => {
  it('is drawn at the size its words are measured at', () => {
    expect(sizeOf('--text-block')).toBe(BLOCK_TEXT.name)
    expect(sizeOf('--text-block-summary')).toBe(BLOCK_TEXT.summary)
    expect(sizeOf('--text-link-words')).toBe(WORDS.size)
    expect(sizeOf('--text-group')).toBe(GROUP_NAME_SIZE)
    // A note's words are written and read in the same size, in the box they are written in and on the canvas.
    expect(sizeOf('--text-block')).toBe(NOTE_TEXT.size)
  })

  it('is set from those tokens, and from no others', () => {
    // A file that was read as nothing matches nothing, so each one is made sure of.
    expect(sheet('tokens.css').length).toBeGreaterThan(1000)
    expect(canvas.length).toBeGreaterThan(1000)

    expect(sizeTokenOf('.block__name')).toBe('--text-block')
    expect(sizeTokenOf('.block__rename')).toBe('--text-block')
    expect(sizeTokenOf('.block__summary')).toBe('--text-block-summary')
    expect(sizeTokenOf('.link__label text')).toBe('--text-link-words')
    expect(sizeTokenOf('.group__title')).toBe('--text-group')
    expect(sizeTokenOf('.note')).toBe('--text-block')
    expect(sizeTokenOf('.note__editor')).toBe('--text-block')
  })
})
