import { describe, expect, it } from 'vitest'

/*
 * The layout of the app shell is a few lines of style, and a wrong one once closed the canvas to
 * nothing. This reads the sheet and holds the lines that keep each part in a track of its own.
 */

// Read at build time, so this test needs nothing from the file system.
const sheets = import.meta.glob<string>(['./*.css', '../panels/**/*.css', '../canvas/**/*.css'], {
  eager: true,
  query: '?raw',
  import: 'default',
})
/** The sheets as the page reads them: each group in the order the page loads it, so a rule stands where it stood. */
const groupOf = (files: readonly string[]): string =>
  files.map((file) => Object.entries(sheets).find(([path]) => path.endsWith(file))?.[1] ?? '').join('\n')
const app = groupOf(['app-bar.css', 'app-panels.css', 'app-overlays.css'])
const base = groupOf(['base.css'])
const tokens = groupOf(['tokens.css'])
const sheet = app
const panels = groupOf(['inspector.css', 'flows.css', 'sheets.css', 'map.css'])

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** What a rule says, from wherever it is written in a sheet. Nothing, where the sheet has no such rule. */
const ruleOf = (css: string, selector: string): string => css.match(new RegExp(`(?:^|\\n)\\s*${escaped(selector)}\\s*\\{[^}]*\\}`))?.[0] ?? ''

/** What the one rule says that lists these selectors, in this order. Nothing, where the sheet has no such rule. */
const ruleListing = (css: string, selectors: readonly string[]): string =>
  css.match(new RegExp(`(?:^|\\n)\\s*${selectors.map(escaped).join(',\\s*')}\\s*\\{[^}]*\\}`))?.[0] ?? ''

/** The first rule of the app in a sheet, as the app is named with both of its states. */
const appOf = (css: string): string => ruleOf(css, '.app')

/** What stands inside the at-rule that holds `selector`, such as a rule for a width of the window. Nothing, where the sheet has no such rule. */
function block(css: string, at: string, selector: string): string {
  for (const match of css.matchAll(new RegExp(`${escaped(at)}\\s*\\{`, 'g'))) {
    let depth = 0
    for (let atChar = match.index + match[0].length - 1; atChar < css.length; atChar++) {
      if (css[atChar] === '{') depth++
      if (css[atChar] === '}' && --depth === 0) {
        const found = css.slice(match.index, atChar)
        // The comments of a block are left out, so that a selector named in one is not taken for a rule.
        if (found.replace(/\/\*[\s\S]*?\*\//g, '').includes(selector)) return found
        break
      }
    }
  }
  return ''
}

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

  it('stands the tips of a first visit in a row of their own, above the panels and the canvas', () => {
    // The shell's rows are held to one shape, for a reason the test of the style system keeps, so the tips take none of
    // them: the body holds a row for them, and then the panels and the canvas. Nothing changes where no tips are shown.
    expect(sheet).toMatch(/\.app__body:has\(> \.tips\)\s*\{[^}]*grid-template-rows:\s*auto minmax\(0, 1fr\);/)
    expect(sheet).toMatch(/\n\.tips\s*\{[^}]*grid-column:\s*1 \/ -1;/)
    // Where the review floats over the canvas it would cover the end of the bar, so there it starts under the tips.
    const narrow = sheet?.slice(sheet.indexOf('@media (width < 900px)')) ?? ''
    expect(narrow).toMatch(/\.app__body:has\(> \.tips\) \.inspector\s*\{[^}]*grid-row:\s*2;/)
  })

  it('lets a suggestion\u2019s reason take a third line where the blocks panel is narrower', () => {
    // Why a block is suggested is the point of suggesting it. Two lines of the narrow panel hold about 36 characters.
    const lines = (clamp: number): string | undefined =>
      sheet?.match(new RegExp(`\\.palette__group--next \\.palette__detail\\s*\\{[^}]*-webkit-line-clamp:\\s*${clamp};`))?.[0]
    const narrow = sheet?.slice(sheet.indexOf('@media (width < 980px) {\n  .palette__group--next'))

    expect(lines(2)).toBeDefined()
    expect(narrow?.match(/-webkit-line-clamp:\s*3;/)).not.toBeNull()
  })

  it('under 980, gives the shell three rows for a bar that wraps, and makes the bar wrap', () => {
    // Found in WebKit on 14 December, with this block lost from the sheet: the bar kept its one row, the name of the diagram was
    // written under the buttons beside it, and the canvas had no more height than the bar left it.
    const narrow = block(app, '@media (width < 980px)', '.topbar')
    expect(appOf(narrow)).toMatch(/grid-template-rows:\s*auto minmax\(0, 1fr\) auto;/)
    expect(ruleOf(narrow, '.topbar')).toMatch(/flex-wrap:\s*wrap;/)
  })

  it('keeps the app the width of the window in WebKit, whatever the least width of the bar', () => {
    // An auto column is never narrower than the least width of what stands in it, and WebKit, the engine of Safari, took the
    // bar's least width as its name and its buttons together, though the bar is made to wrap. The whole app was 461 wide in a
    // window 375 wide, with the right of the canvas cut off.
    expect(appOf(app)).toMatch(/grid-template-columns:\s*minmax\(0, 1fr\);/)
    expect(ruleOf(app, '.topbar')).toMatch(/min-width:\s*0;/)
  })

  it('under 600, keeps every sheet of the bar and the review inside a phone-sized window', () => {
    const phone = block(app, '@media (width < 600px)', '.topbar .popover')
    expect(ruleOf(phone, '.topbar')).toMatch(/position:\s*relative;/)
    expect(ruleOf(phone, '.topbar .popover-anchor')).toMatch(/position:\s*static;/)
    // A sheet is the bar less a margin at each side, from whatever button it came, and ends above the foot of the window.
    const popover = ruleOf(phone, '.topbar .popover')
    expect(popover).toMatch(/left:\s*var\(--space-12\);/)
    expect(popover).toMatch(/right:\s*var\(--space-12\);/)
    expect(popover).toMatch(/width:\s*auto;/)
    expect(popover).toMatch(/max-height:\s*calc\(100dvh - 100% - var\(--space-20\)\);/)
    // The review is the window wide, and covers the canvas. It is named with what holds it, for the panel's own sheet is read
    // after this one and sets its width; and it is taken out of the third track, where it was one pixel wide.
    const review = ruleOf(phone, '.app__body > .inspector')
    expect(review).toMatch(/grid-column:\s*auto;/)
    expect(review).toMatch(/left:\s*0;/)
    expect(review).toMatch(/right:\s*0;/)
    expect(review).toMatch(/width:\s*auto;/)
    // The buttons never shrink and stand at the right of their row. While the diagram is only looked at, the name takes what is
    // left of the row and is cut short; WebKit does not count the room between the two when it decides whether they fit.
    expect(ruleOf(phone, '.topbar__actions')).toMatch(/margin-left:\s*auto;/)
    expect(ruleOf(phone, '.topbar--viewing')).toMatch(/flex-wrap:\s*nowrap;/)
    expect(ruleOf(phone, '.topbar--viewing .topbar__brand')).toMatch(/flex:\s*1 1 0;/)
    expect(ruleOf(phone, '.topbar--viewing .topbar__brand .popover-anchor')).toMatch(/min-width:\s*0;/)
    expect(ruleOf(phone, '.topbar--viewing .topbar__diagram')).toMatch(/max-width:\s*100%;/)
  })

  it('where a finger is the pointer, makes every control 44 on a side', () => {
    const touch = block(tokens, '@media (pointer: coarse)', ':root')
    for (const height of ['--control-s', '--control-m', '--control-l']) expect(touch).toMatch(new RegExp(`${height}:\\s*44px;`))

    const coarse = block(app, '@media (pointer: coarse)', '.statusbar')
    // The buttons and links of the line under the canvas. None of them is made to be shown: the way to the source stays left out
    // where the line is short.
    const line = ruleListing(coarse, ['.statusbar__link', '.statusbar__toggle', '.statusbar__count', '.statusbar__overlaps'])
    expect(line).toMatch(/min-width:\s*var\(--space-44\);/)
    expect(line).toMatch(/min-height:\s*var\(--space-44\);/)
    expect(line).not.toMatch(/display:/)
    expect(ruleOf(coarse, '.statusbar')).toMatch(/min-height:\s*var\(--space-44\);/)
    expect(ruleListing(coarse, ['.more__row', '.more__back', '.diagrams__row', '.diagrams__open', '.palette__item'])).toMatch(/min-height:\s*var\(--space-44\);/)
    // The keys of the tools are no use without a keyboard, and what a button says on hover stays after a tap.
    expect(ruleOf(coarse, '.statusbar__hint--quiet')).toMatch(/display:\s*none;/)
    expect(ruleOf(coarse, '.icon-button::after')).toMatch(/display:\s*none;/)
    // iOS Safari zooms the page in on a field whose words are under 16 pixels. The fields are drawn by the panels' sheet.
    const coarseFields = block(panels, '@media (pointer: coarse)', '.text-input')
    expect(ruleListing(coarseFields, ['.text-input', 'textarea', 'select'])).toMatch(/font-size:\s*var\(--text-2xl\);/)
  })

  it('writes for Safari what it reads only with its own name, and measures a sheet by the window as it is', () => {
    // Every user-select in the sheets has its WebKit name beside it.
    for (const [name, css] of Object.entries(sheets)) {
      for (const [, declarations] of (css ?? '').matchAll(/\{([^{}]*)\}/g)) {
        if (/(^|;|\s)user-select:/.test(declarations ?? '')) expect(declarations, name).toMatch(/-webkit-user-select:/)
      }
    }
    // In iOS Safari 100vh is the window with the browser's bars put away, so a long sheet ended under them.
    expect(app).toMatch(/\n\.popover\s*\{[^}]*max-height:\s*calc\(100dvh - 70px\);/)
    // A sheet that asks something is never taller than the window, or its buttons stand below it.
    const card = ruleOf(app, '.dialog__card')
    expect(card).toMatch(/max-height:\s*calc\(100dvh - var\(--space-48\)\);/)
    expect(card).toMatch(/overflow-y:\s*auto;/)
    // A control is tapped without the wait for a second tap.
    expect(base).toMatch(/\[role='button'\]\s*\{[^}]*touch-action:\s*manipulation;/)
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
  it('keeps the tour bar and the newer-version bar from covering the canvas or the review panel', () => {
    expect(body).toMatch(/overflow:\s*hidden;/)
    expect(ruleOf(panels, '.inspector')).toMatch(/min-height:\s*0;/)
    expect(ruleOf(app, '.app__foot')).toMatch(/flex-direction:\s*column;/)
    expect(ruleOf(panels, '.versionbar')).toMatch(/z-index:\s*2;/)
    expect(ruleOf(panels, '.versionbar .button')).toMatch(/white-space:\s*nowrap;/)
    const rowNote = ruleOf(panels, '.share__row-note')
    expect(rowNote).toMatch(/-webkit-line-clamp:\s*2;/)
    expect(rowNote).toMatch(/overflow:\s*hidden;/)
    expect(sheet).toMatch(/\.app__body:has\(> \.tour-bar\)\s*\{[^}]*grid-template-rows:\s*auto minmax\(0, 1fr\);/)
    expect(sheet).toMatch(/\.app__body:has\(> \.tips\):has\(> \.tour-bar\)\s*\{[^}]*grid-template-rows:\s*auto auto minmax\(0, 1fr\);/)
  })
})

describe('the rows of the review panel', () => {
  it('keep the tab row and the panel it sits in the width of the window, however many tabs there are', () => {
    // Five tabs and a badge are wider than the panel: the row scrolls sideways rather than push the panel past the window.
    expect(ruleOf(panels, '.tabs')).toMatch(/overflow-x:\s*auto/)
    expect(ruleOf(panels, '.inspector__body')).toMatch(/min-width:\s*0/)
  })
})
