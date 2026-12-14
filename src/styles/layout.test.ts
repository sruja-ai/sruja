import { describe, expect, it } from 'vitest'

/*
 * The layout of the app shell is a few lines of style, and a wrong one once closed the canvas to
 * nothing. This reads the sheet and holds the lines that keep each part in a track of its own.
 */

// Read at build time, so this test needs nothing from the file system.
const [sheet] = Object.values(
  import.meta.glob<string>(['./app.css'], { eager: true, query: '?raw', import: 'default' }),
)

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

  it('lets the status line go on to a second row where it is too short, instead of writing its sides over each other', () => {
    // Seen on the built app, 500 wide and narrower: its two sides shrink, but what is written in them cannot, so at 390 wide
    // "Saved", the counts, "1 question" and "Documentation" were written over each other by 130 pixels.
    const line = sheet?.match(/\n\.statusbar\s*\{[^}]*\}/)?.[0]
    expect(line).toMatch(/flex-wrap:\s*wrap;/)
    expect(line).toMatch(/min-height:\s*var\(--statusbar-h\);/)
    expect(line).not.toMatch(/\n\s+height:/)
    // On a row of its own, the second side stands at the right, where it stood on one row.
    expect(sheet).toMatch(/\n\.statusbar__side--right\s*\{[^}]*margin-left:\s*auto;/)
  })

  it('lets each side of the status line wrap what it holds, where it is too long for a row of its own', () => {
    // The counts grow with the diagram ("12 blocks · 3 notes · 14 connections · 9 questions"), and a window can be 320 wide.
    const side = sheet?.match(/\n\.statusbar__side\s*\{[^}]*\}/)?.[0]
    expect(side).toMatch(/flex-wrap:\s*wrap;/)
    expect(side).toMatch(/white-space:\s*normal;/)
  })

  it('lets what the status line says of the tool in use go on to a second row, where it is longer than the window', () => {
    // "Link from Customer registry: click another block to join it. Esc gives up." is longer than the line in a window 320 wide.
    const hint = sheet?.match(/\n\.statusbar__hint\s*\{[^}]*\}/)?.[0]
    expect(hint).toMatch(/min-width:\s*0;/)
    expect(hint).toMatch(/white-space:\s*normal;/)
    expect(hint).not.toMatch(/flex:\s*none;/)
  })

  it('stands the messages on the status line, however tall it is', () => {
    // They stood a fixed distance above the foot of the window, measured for a line one row tall: on a line of two rows they
    // would have been written over its second row.
    const shell = sheet?.match(/\n\.app\s*\{[^}]*\}/)?.[0]
    const messages = sheet?.match(/\n\.toasts\s*\{[^}]*\}/)?.[0]
    expect(shell).toMatch(/position:\s*relative;/)
    expect(messages).toMatch(/position:\s*absolute;/)
    expect(messages).toMatch(/grid-row:\s*-2 \/ -1;/)
    expect(messages).toMatch(/bottom:\s*calc\(100% \+ var\(--space-24\)\);/)
    expect(messages).not.toMatch(/var\(--statusbar-h\)/)
    // While the app is loading there is no line under a canvas: the messages stand where it would be.
    expect(sheet).toMatch(/\n\.app--loading \.toasts\s*\{[^}]*bottom:\s*calc\(var\(--statusbar-h\) \+ var\(--space-24\)\);/)
  })

  it('keeps the names of the packs, the ways out and the zoom of the status line to one line each', () => {
    // A side wraps what it holds now. These are cut with an ellipsis, or kept whole, as they were when nothing in the line wrapped.
    for (const selector of ['.statusbar__packs', '.statusbar__link', '.statusbar__zoom']) {
      expect(sheet?.match(new RegExp(`\\n${selector}\\s*\\{[^}]*\\}`))?.[0]).toMatch(/white-space:\s*nowrap;/)
    }
  })

  it('lets the quiet keys in the status line give way before anything in it goes on to a second row', () => {
    // The keys are in the help sheet, and under 1180 wide they are not said here at all. Sized from nothing, they no longer make
    // the line too long: with two packs on show and everything selected, they sent the second side to another row at 1280 wide.
    const quiet = sheet?.match(/\n\.statusbar__hint--quiet\s*\{[^}]*\}/)?.[0]
    expect(quiet).toMatch(/flex:\s*1 1 0%;/)
    expect(quiet).toMatch(/min-width:\s*0;/)
    // As wide as their words where there is room, and shortened from their end where there is not.
    expect(quiet).toMatch(/max-width:\s*max-content;/)
    expect(quiet).toMatch(/overflow:\s*hidden;/)
    expect(quiet).toMatch(/text-overflow:\s*ellipsis;/)
  })

  it('keeps what the status line says of the tool in use between its sides, where each has room to spare', () => {
    // The second side asks for the room of a row, and would take all of it: the keys of a tool slid up against the left side.
    const hint = sheet?.match(/\n\.statusbar__hint\s*\{[^}]*\}/)?.[0]
    expect(hint).toMatch(/margin-left:\s*auto;/)
  })

  it('keeps the status line from running into itself on a narrow window, by giving up what is written elsewhere', () => {
    // The names of the other packs are in the Packs menu too, and the source stands beside the guide in the repository.
    const givenUp = sheet?.match(/@media \(width < 900px\)\s*\{\s*\.statusbar__packs,\s*\.statusbar__link--spare\s*\{[^}]*display: none;/)?.[0]
    // The way to the guide is the only one from the app, so nothing may hide it.
    const guideHidden = sheet?.match(/\.statusbar__link\s*\{[^}]*display:\s*none/)

    expect(givenUp).toBeDefined()
    expect(guideHidden).toBeNull()
  })

  it('keeps the actions of the top bar at the right where it wraps, so that the sheet under More opens inside the window', () => {
    // Found by hand at 390 wide, with a diagram called "video-meeting (2)": the bar took two rows, and the actions began the second
    // one at the left, where a line's only thing stands. The More button stood 187 from the right edge of the window, and its sheet,
    // 340 wide and hung from that button, began 137 off the left of the window, taking the names of every row with it.
    const wraps = sheet?.slice(sheet.indexOf('@media (width < 980px) {\n  .app {')) ?? ''
    expect(wraps).toMatch(/\.topbar__actions\s*\{[^}]*margin-left:\s*auto;/)
  })

  it('lets no sheet be wider than the window, less a margin at each side', () => {
    // The sheet under More is 340 wide. Right under its button, in a window 320 wide, it would still stand 20 past the left.
    expect(sheet?.match(/\.popover\s*\{[^}]*max-width:\s*calc\(100vw - var\(--space-24\)\);/)?.[0]).toBeDefined()
  })
})
