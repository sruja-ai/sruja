import { describe, expect, it } from 'vitest'

/*
 * The layout of the app shell is a few lines of style, and a wrong one once closed the canvas to
 * nothing. This reads the sheet and holds the lines that keep each part in a track of its own.
 */

// Read at build time, so this test needs nothing from the file system.
const sheets = import.meta.glob<string>(['./app.css', '../panels/panels.css'], { eager: true, query: '?raw', import: 'default' })
const sheet = Object.entries(sheets).find(([path]) => path.endsWith('app.css'))?.[1]
const panels = Object.entries(sheets).find(([path]) => path.endsWith('panels.css'))?.[1] ?? ''

const body = sheet?.match(/\.app__body\s*\{[^}]*\}/)?.[0] ?? ''

/** Every rule written for one selector, wherever it comes in the sheet. */
const rulesOf = (selector: string): string[] =>
  [...(sheet?.matchAll(new RegExp(`(?:^|\\n)${selector.replace('.', '\\.')}\\s*\\{[^}]*\\}`, 'g')) ?? [])].map((match) => match[0])

/** The track a selector is placed in, from whichever of its rules says so. */
const trackOf = (selector: string): string | undefined =>
  rulesOf(selector)
    .map((rule) => rule.match(/grid-column:\s*([^;]+);/)?.[1]?.trim())
    .find((track) => track !== undefined)

describe('the layout of the app shell', () => {
  it('is read, and is a sheet with something in it', () => {
    expect(sheet?.length ?? 0).toBeGreaterThan(1000)
  })

  it('gives the blocks panel, the canvas and the review panel a track each', () => {
    expect(body).toMatch(/grid-template-columns:\s*auto minmax\(0, 1fr\) auto;/)
    expect(trackOf('.palette')).toBe('1')
    expect(trackOf('.app__canvas')).toBe('2')
    expect(trackOf('.inspector')).toBe('3')
  })

  it('keeps the canvas in its own track when the window is narrow, instead of on top of the blocks panel', () => {
    const narrow = sheet?.slice(sheet.indexOf('@media (width < 900px)')) ?? ''
    expect(narrow).toMatch(/\.app__body\s*\{[^}]*grid-template-columns:\s*auto minmax\(0, 1fr\);/)
    expect(narrow).toMatch(/\.app__canvas\s*\{[^}]*grid-column:\s*2;/)
    expect(narrow).toMatch(/\.inspector\s*\{[^}]*position:\s*absolute;/)
  })

  it('keeps what floats on the canvas clear of the review panel when the panel floats over the canvas', () => {
    const narrow = sheet?.slice(sheet.indexOf('@media (width < 900px)')) ?? ''
    // The rule for something on the canvas when the panel floats over it.
    const over = (selector: string): string => {
      const at = narrow.indexOf(`.app__body:has(> .inspector) ${selector} {`)
      return at < 0 ? '' : narrow.slice(at, narrow.indexOf('}', at))
    }

    // The play button is centred in the part of the canvas that is left on show, and the small map sits beside the panel.
    expect(over('.canvas-play')).toMatch(/left:\s*calc\(50% - var\(--panel-w\) \/ 2\);/)
    expect(over('.canvas__minimap')).toMatch(/margin-right:\s*calc\(var\(--panel-w\) \+ var\(--space-16\)\);/)
  })

  it('lets a suggestion\u2019s reason take a third line where the blocks panel is narrower', () => {
    // Why a block is suggested is the point of suggesting it. Two lines of the narrow panel hold about 36 characters.
    const lines = (clamp: number): string | undefined =>
      sheet?.match(new RegExp(`\\.palette__group--next \\.palette__detail\\s*\\{[^}]*-webkit-line-clamp:\\s*${clamp};`))?.[0]
    const narrow = sheet?.slice(sheet.indexOf('@media (width < 980px) {\n  .palette__group--next'))

    expect(lines(2)).toBeDefined()
    expect(narrow?.match(/-webkit-line-clamp:\s*3;/)).not.toBeNull()
  })

  it('keeps the status line from running into itself on a narrow window, by giving up what is written elsewhere', () => {
    // The names of the other packs are in the Packs menu too, and the source stands beside the guide in the repository.
    const givenUp = sheet?.match(/@media \(width < 900px\)\s*\{\s*\.statusbar__packs,\s*\.statusbar__link--spare\s*\{[^}]*display: none;/)?.[0]
    // The way to the guide is the only one from the app, so nothing may hide it.
    const guideHidden = sheet?.match(/\.statusbar__link\s*\{[^}]*display:\s*none/)

    expect(givenUp).toBeDefined()
    expect(guideHidden).toBeNull()
  })
})

describe('the rows of the review panel', () => {
  it('keep the tab row and the panel it sits in the width of the window, however many tabs there are', () => {
    // Five tabs and a badge are wider than the panel: the row scrolls sideways rather than push the panel past the window.
    expect(panels.match(/\.tabs\s*\{[^}]*overflow-x:\s*auto/)).not.toBeNull()
    expect(panels.match(/\.inspector__body\s*\{[^}]*min-width:\s*0/)).not.toBeNull()
  })
})
