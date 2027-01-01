import { describe, expect, it } from 'vitest'

/*
 * The look is a system, and a system holds only while something holds it. A space comes from the steps in tokens.css, a weight
 * from its four, the space between lines from its three, and what lies over what from its layers. These read the sheets as text
 * and find what was written by hand instead. A length may still be written by hand where there is a reason for it, and each of
 * those stands in a short list here with its reason.
 */

// The sheets and the components, as text. Read at build time, so this test needs nothing from the file system.
const sheets = import.meta.glob<string>(['./*.css', '../panels/**/*.css', '../canvas/**/*.css', '../check/**/*.css'], {
  eager: true,
  query: '?raw',
  import: 'default',
})
const components = import.meta.glob<string>(['../**/*.tsx', '!../**/*.test.tsx'], { eager: true, query: '?raw', import: 'default' })

/** A rule that is part of the drawing on the canvas, or of the picture on an empty one. Its lengths are the model's. */
const DRAWING = /\.(?:block|group|note|link(?:__|-line)|layer-band|opens-marker|canvas__words|canvas-empty__(?:art|block|link)|react-flow__(?:node|handle|edge|resize|pane|viewport-portal))(?![a-z])/

/** What is set out with a space: around a thing, between things, and from an edge. */
const SPACE = /^(?:padding|margin|gap|row-gap|column-gap|inset|top|right|bottom|left|translate|scroll-margin|scroll-padding)/

/** A colour written out, rather than taken from a token. */
const COLOUR = /#[\da-f]{3,8}\b|rgba?\(|hsla?\(/i

/** A length written out in a value: a number of pixels that is not in the name of a token. */
const lengthIn = (value: string): string | null => /(^|[\s,(+*-])(-?\d*\.?\d+)px/.exec(value.replace(/var\(--[\w-]+/g, 'token'))?.[2] ?? null

type Rule = { sheet: string; selector: string; property: string; value: string }

/** Every declaration of the sheets, with the name of its sheet and its selector. A comment is not part of a selector. */
function declarations(css: string, sheet: string): Rule[] {
  const rules: Rule[] = []
  // A comment is taken out by a space of the same shape, so that nothing else moves.
  const text = css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, ' '))
  for (const [, head, body] of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = (head ?? '').split(/\s+/).filter(Boolean).join(' ')
    for (const declaration of (body ?? '').split(';')) {
      const colon = declaration.indexOf(':')
      if (colon === -1) continue
      const property = declaration.slice(0, colon).trim()
      const value = declaration.slice(colon + 1).trim().replace(/\s+/g, ' ')
      if (property && value && !property.startsWith('--')) rules.push({ sheet, selector, property, value })
    }
  }
  return rules
}

/**
 * A length that is still written by hand in the interface, each with the reason. It is looked for by its selector and
 * what it sets, so that the reason is read next to the place.
 */
const BY_HAND: readonly (readonly [selector: string, what: string, length: string, reason: string])[] = [
  ['.visually-hidden', 'margin', '-1px', 'the usual way of keeping a thing for a screen reader alone'],
  ['.ovpage__tab', 'margin-bottom', '-1px', "the tab's own underline lies over the row's line, one pixel into it, so the two read as one"],
  ['.app:has(.selection-bar) .toasts', 'bottom', '2px', 'the border of the bar for a selection, which the messages stand above'],
  ['.layer-bands', 'z-index', '-1000', 'behind all that React Flow draws, which it numbers from a thousand'],
  ['.link__label-editor', 'z-index', '1100', 'above the selected connection that React Flow draws at 1000, so the inline label editor stays above it'],
  ['.block__resize-handle.bottom.right.react-flow__resize-control.handle', 'z-index', '10', 'above the room to press round the drill-down mark, so that corner of a selected block resizes at every zoom, the other handles left under the marks they sit by'],
  ['.switch__knob', 'background', '#fff', 'a physical knob stays light on the off track and on the accent track, in every theme'],
  ['.share__google', 'background', '#fff', "Google's sign-in branding keeps the white button white — the light theme's button, and the loud way in on a dark sheet"],
  ['.share__google', 'color', '#1f1f1f', "Google's sign-in branding keeps the words dark on the white button"],
  ["[data-theme='dark'] .share__google.is-quiet", 'background', '#131314', "Google's approved dark-theme button fill, the quiet way in on a dark sheet"],
  ["[data-theme='dark'] .share__google.is-quiet", 'border-color', '#8e918f', "the dark-theme button's own stroke, as that spec draws it"],
  ["[data-theme='dark'] .share__google.is-quiet", 'color', '#e3e3e3', "the dark-theme button's own words on its dark fill"],
  ['.share__github-mark', 'fill', '#000', "GitHub's logo rules allow its mark in black or white only"],
  ["[data-theme='dark'] .is-quiet .share__github-mark", 'fill', '#fff', "GitHub's white mark, on the dark button"],
  ['.flows__kind', 'line-height', 'var(--control-m)', 'a label standing where a control would be, as tall as that control'],
  // The link to here keeps its words small but reaches the height a finger is counted against
  // (TARGET, scripts/smoke-webkit.mjs): the padding is that reach less the words it grows from, and
  // the margin is as negative as the padding, so pulling the reach up over the name moves nothing.
  ['.topbar__crumb-link', 'padding', '29px', 'the hit area a finger is counted against, less the small words it grows from'],
  ['.topbar__crumb-link', 'margin', '-29px', 'as negative as the reach, so pulling the hit area up over the name moves nothing'],
  // The words on the canvas are measured in the model at these heights, and a test holds the two together.
  ['.block__name', 'line-height', '17px', 'measured in the model'],
  ['.block__summary', 'line-height', '15px', 'measured in the model'],
  ['.group__title', 'line-height', '16px', 'measured in the model'],
  ['.note', 'line-height', '17px', 'measured in the model'],
  ['.note__editor', 'line-height', '17px', 'measured in the model'],
]

/** Whether a value is a length, or holds one as a part of its own and not only inside the name of something else. */
const holds = (value: string, length: string): boolean => value === length || value.split(/\s+/).some((piece) => piece.replace(/[()+]/g, '') === length)

/** A length written by hand that no reason covers, each as "sheet: selector { property: value }". */
function handWritten(css: string, sheet: string): string[] {
  const found: string[] = []
  for (const { selector, property, value } of declarations(css, sheet)) {
    const covered = BY_HAND.some(([bySelector, what, length]) => bySelector === selector && what === property && holds(value, length))
    if (covered) continue
    if (property === 'z-index') {
      // Inside a part that makes a layer of its own, as a dialog does, what is on top is counted from 0.
      // The node that carries a card of named views stands over its neighbours while the card is out
      // (roadmap #199): React Flow gives every node a z-index in a style of its own, so the one that
      // matters is the tooltip's layer raised over them.
      if (
        !/^var\(--z-[\w-]+\)$/.test(value) &&
        !/^-?\d$/.test(value) &&
        !/^calc\(var\(--z-tooltip\) \+ \d+\)( !important)?$/.test(value)
      )
        found.push(`${sheet}: ${selector} { z-index: ${value} }`)
    } else if (property === 'font-weight') {
      if (!/^var\(--weight-(?:regular|medium|semibold|bold)\)$/.test(value)) found.push(`${sheet}: ${selector} { font-weight: ${value} }`)
    } else if (property === 'line-height') {
      if (!/^var\(--leading-(?:none|tight|body)\)$/.test(value)) found.push(`${sheet}: ${selector} { line-height: ${value} }`)
    } else if (COLOUR.test(value)) {
      found.push(`${sheet}: ${selector} { ${property}: ${value} }`)
    } else if (SPACE.test(property) && !DRAWING.test(selector)) {
      const length = lengthIn(value)
      // One pixel is a nudge: an icon set a little to sit level with the words beside it.
      if (length !== null && length !== '1') found.push(`${sheet}: ${selector} { ${property}: ${value} }`)
    }
  }
  return found
}

/** What the sheets allow of a window's width, and of the canvas's own. */
const WIDTHS = ['560', '600', '720', '900', '980', '1180']

/** A rule about a width that is not written the one way, or is not one of the widths. A rule about the pointer is not about a width. */
function otherWidths(css: string, sheet: string): string[] {
  const found: string[] = []
  for (const [, kind, condition] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/@(media|container)\s+([^{]+)\{/g)) {
    const rule = (condition ?? '').trim()
    const asked = /\(width < (\d+)px\)/.exec(rule)
    if (kind === 'media' && ['(prefers-reduced-motion: reduce)', '(pointer: coarse)', '(forced-colors: active)', 'print'].includes(rule)) continue
    // The heights a container query may ask about. 300px is where a short landscape canvas turns the
    // zoom controls on their side and puts the empty canvas down to its actions. 491px is the fit
    // budget's boundary for the key above the small map: below a canvas 491px tall, the budget holds
    // no head and two lines of the key (44px * 3, at 75% * 491 - 236), and the key goes back to the
    // foot over the map.
    if (kind === 'container' && ['(height < 300px)', '(height < 491px)'].includes(rule)) continue
    if (asked && WIDTHS.includes(asked[1]!) && (kind === 'media') === (asked[1] !== '560')) continue
    found.push(`${sheet}: @${kind} ${rule}`)
  }
  return found
}

/** How much a selector insists: the classes it names, here and inside what it asks of what is around it, and its states. */
const weight = (selector: string): number => (selector.match(/\.[\w-]+|:(?!not\()[\w-]+/g) ?? []).length

/**
 * The states of the app that give it rows of their own without that being one row, or say less than the plain rule for the app does.
 * In a narrow window that rule gives three rows, for a top bar that wraps; a talk, or the moment of loading, has no bars and one row.
 * A rule of the same strength written later wins, and the canvas is left with no height at all.
 */
function weakRows(css: string, sheet: string): string[] {
  const rows = declarations(css, sheet).filter((rule) => rule.property === 'grid-template-rows' && /^\.app(?!\w)/.test(rule.selector))
  const plain = Math.max(0, ...rows.filter((rule) => rule.selector === '.app').map((rule) => weight(rule.selector)))
  return rows
    .filter((rule) => rule.selector !== '.app' && (weight(rule.selector) <= plain || rule.value !== 'minmax(0, 1fr)'))
    .map((rule) => `${sheet}: ${rule.selector} { grid-template-rows: ${rule.value} }`)
}

// The tokens, as text: the colours of each theme are read from them, as the sheets take them.
const tokens: string = (import.meta.glob<string>(['./tokens.css'], { eager: true, query: '?raw', import: 'default' })['./tokens.css'] ??= '')

/** The value of each custom property, by the selector of the rule that sets it. */
function tokenValues(css: string): Record<string, Record<string, string>> {
  const found: Record<string, Record<string, string>> = {}
  for (const [, head, body] of css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    // One rule may serve several selectors: the light tokens apply to :root and to an element that names the light theme.
    for (const selector of (head ?? '').split(',').map((one) => one.trim()).filter(Boolean)) {
      const values = (found[selector] ??= {})
      for (const [, name, value] of (body ?? '').matchAll(/(--[\w-]+):\s*([^;]+);/g)) if (name && value) values[name] = value.trim()
    }
  }
  return found
}

/** A colour of six hex digits, as red, green and blue. */
const rgb = (hex: string): [number, number, number] => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16)) as [number, number, number]

/** How bright a colour is to the eye, and from it the contrast between two, as the accessibility guidelines count them. */
function luminance(colour: readonly number[]): number {
  return colour.reduce((total, channel, at) => total + (channel / 255 <= 0.03928 ? channel / 255 / 12.92 : ((channel / 255 + 0.055) / 1.055) ** 2.4) * [0.2126, 0.7152, 0.0722][at]!, 0)
}
const contrast = (one: readonly number[], other: readonly number[]): number => {
  const [brighter, darker] = [luminance(one), luminance(other)].sort((a, b) => b - a) as [number, number]
  return (brighter + 0.05) / (darker + 0.05)
}

/** The value of a token in a theme: what that theme sets, or else what the root sets. */
const tokenIn = (values: Record<string, Record<string, string>>, theme: string, name: string): string => values[`[data-theme='${theme}']`]?.[name] ?? values[':root']?.[name] ?? ''

/** The sizes an icon is drawn at: beside small words, beside the usual words or in a compact control, in the usual button, and on show. */
const ICON_SIZES = [12, 14, 16, 18]
/** The marks drawn on a block on the canvas are part of the drawing, and are measured with it. */
const MARKS_ON_A_BLOCK = /canvas\/nodes\//


describe('the look as a system', () => {
  it('is read, and each sheet has something in it', () => {
    // A sheet that was read as nothing checks nothing, so each one is made sure of.
    for (const name of ['app-bar.css', 'app-panels.css', 'app-overlays.css', 'base.css', 'inspector.css', 'flows.css', 'sheets.css', 'map.css', 'nodes.css', 'tools.css', 'present.css']) {
      const length = Object.entries(sheets).find(([path]) => path.endsWith(name))?.[1].length ?? 0
      expect(length, name).toBeGreaterThan(100)
    }
    expect(Object.keys(components).length).toBeGreaterThan(10)
  })

  it('takes the underline off a button that is a link', () => {
    // "Check a deployment" on the empty canvas is a link dressed as a button; the browser's underline for links
    // showed under that one alone, beside three buttons with none.
    const button = Object.entries(sheets).filter(([path]) => path.endsWith('app-bar.css')).flatMap(([, css]) => declarations(css ?? '', 'app-bar.css')).filter((rule) => rule.selector === '.button')
    expect(button.find((rule) => rule.property === 'text-decoration')?.value).toBe('none')
  })

  it("keeps the empty canvas's four starts on one row of a wide canvas", () => {
    // In 560px the four starts wrapped three and one, the one alone under the others. The first rule is the wide
    // canvas's; the narrower containers have their own below it.
    const widths = Object.entries(sheets).filter(([path]) => path.endsWith('empty-canvas.css')).flatMap(([, css]) => declarations(css ?? '', 'empty-canvas.css')).filter((rule) => rule.selector === '.canvas-empty__content' && rule.property === 'width')
    expect(widths[0]?.value).toBe('min(100%, 760px)')
  })

  it('takes every colour, weight, space between lines, space and layer from a token, or has a reason written here', () => {
    const found = Object.entries(sheets).flatMap(([path, css]) => handWritten(css ?? '', path.split('/').pop() ?? path))
    expect(found).toEqual([])
  })

  it('and the check notices a length written by hand, as these are', () => {
    // One of each sort, and one that is allowed: a nudge of a pixel, and a drawing on the canvas.
    const sheet = '.a { padding: 13px; z-index: 45; font-weight: 650; line-height: 1.4; color: #123456; gap: 1px } .block__x { padding: 13px }'
    expect(handWritten(sheet, 'x.css')).toEqual(['x.css: .a { padding: 13px }', 'x.css: .a { z-index: 45 }', 'x.css: .a { font-weight: 650 }', 'x.css: .a { line-height: 1.4 }', 'x.css: .a { color: #123456 }'])
  })

  it('asks about the width of the window in the one way, at one of the four widths', () => {
    const found = Object.entries(sheets).flatMap(([path, css]) => otherWidths(css ?? '', path.split('/').pop() ?? path))
    expect(found).toEqual([])
    expect(otherWidths('@media (max-width: 1100px) { .a { color: red } } @media (width < 1000px) { .a { color: red } }', 'x.css')).toEqual([
      'x.css: @media (max-width: 1100px)',
      'x.css: @media (width < 1000px)',
    ])
  })

  it('lets a talk, and the moment of loading, give the app one row in a narrow window too', () => {
    // Until 12 December the rule for a window under 980 won there, and a talk showed no diagram at all.
    const found = Object.entries(sheets).flatMap(([path, css]) => weakRows(css ?? '', path.split('/').pop() ?? path))
    expect(found).toEqual([])
    // A talk named once, as it was; a talk named twice but given three rows; and loading as it should be, which is not listed.
    expect(
      weakRows(
        '@media (width < 980px) { .app { grid-template-rows: auto minmax(0, 1fr) auto } } .app--presenting { grid-template-rows: minmax(0, 1fr) } .app.app--presenting { grid-template-rows: auto auto auto } .app.app--loading { grid-template-rows: minmax(0, 1fr) }',
        'x.css',
      ),
    ).toEqual(['x.css: .app--presenting { grid-template-rows: minmax(0, 1fr) }', 'x.css: .app.app--presenting { grid-template-rows: auto auto auto }'])
  })

  it('lets the first row of the bar of a talk go on to a second line, so that nothing in it is written over anything else', () => {
    // The scenario is sized by what it holds, so that the line breaks before the hint or the tools where they do not fit, and the
    // tools, on a line of their own, stand at the right. Until 12 December the box round the scenario shrank while the scenario kept
    // its width, and the line of keys stood over it in a window under 980 with the legend on.
    const said = Object.entries(sheets).flatMap(([path, css]) => declarations(css ?? '', path.split('/').pop() ?? path))
    const says = (selector: string, property: string, value: string) => said.some((rule) => rule.selector === selector && rule.property === property && rule.value === value)

    expect(says('.present__row', 'flex-wrap', 'wrap')).toBe(true)
    expect(says('.present__flow', 'flex', '1 1 auto')).toBe(true)
    expect(says('.present__flow .text-input', 'min-width', '0')).toBe(true)
    expect(says('.present__tools', 'margin-left', 'auto')).toBe(true)
  })

  // The quiet sign-in waits on the choice it serves, and waits readable: Google's own themes are
  // used for the quieting, never a fade, which dimmed the words below the contrast minimum on the
  // light sheet and washed the standard-colour mark over the dark one (review of #552).
  it("keeps the export sheet's format names on one line", () => {
    // Four format names share a narrow column; the longest, Animated SVG, used to wrap and grow past the control.
    // One line keeps it inside the control's own height, which stays the height of every such control.
    const format = Object.entries(sheets).filter(([path]) => path.endsWith('inspector.css')).flatMap(([, css]) => declarations(css ?? '', 'inspector.css')).filter((rule) => rule.selector === '.export .segmented__option')
    expect(format.find((rule) => rule.property === 'white-space')?.value).toBe('nowrap')
    expect(format.some((rule) => rule.property === 'height')).toBe(false)
  })

  it("keeps the export sheet's actions at the foot of the window where its body scrolls", () => {
    // The actions are the end of the sheet's scrolling body, so on a phone they used to sit below the fold.
    const actions = Object.entries(sheets).filter(([path]) => path.endsWith('sheets.css')).flatMap(([, css]) => declarations(css ?? '', 'sheets.css')).filter((rule) => rule.selector === '.export .dialog__actions')
    expect(actions.find((rule) => rule.property === 'position')?.value).toBe('sticky')
  })

  it('keeps the waiting sign-in opaque and readable in every theme, its colours Google\u2019s own', () => {
    const sheet = Object.entries(sheets).find(([path]) => path.endsWith('sheets.css'))?.[1] ?? ''
    const said = declarations(sheet, 'sheets.css')
    const of = (selector: string, property: string) =>
      said.find((rule) => rule.selector === selector && rule.property === property)?.value ?? ''

    expect(of('.share__google.is-quiet', 'opacity')).toBe('')
    // rgb reads six digits; the light button's fill is written short.
    const six = (hex: string) => (hex.length === 4 ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}` : hex)
    const light = contrast(rgb(six(of('.share__google', 'color'))), rgb(six(of('.share__google', 'background'))))
    const dark = contrast(rgb(of("[data-theme='dark'] .share__google.is-quiet", 'color')), rgb(of("[data-theme='dark'] .share__google.is-quiet", 'background')))
    expect(light, 'the light sheet').toBeGreaterThanOrEqual(4.5)
    expect(dark, 'the dark sheet').toBeGreaterThanOrEqual(4.5)
  })

  it('keeps the count on the pill that starts a talk readable in every theme, as the words of the pill are', () => {
    // The count stands on a chip of the pill's strong shade, which stands away from the words in every theme. Until
    // 12 December it was a chip of the words' own colour, which stands towards them: the count read at 3.0:1 in the
    // light theme, where 4.5:1 is the least for words this small.
    const values = tokenValues(tokens)
    const canvas = ['nodes.css', 'tools.css', 'present.css'].map((file) => Object.entries(sheets).find(([path]) => path.endsWith(file))?.[1] ?? '').join('\n')
    const chip = declarations(canvas, 'canvas.css').find((rule) => rule.selector === '.canvas-play__count' && rule.property === 'background')
    const mixed = /color-mix\(in srgb, var\((--[\w-]+)\) (\d+)%/.exec(chip?.value ?? '')
    expect(mixed).not.toBeNull()

    for (const theme of ['light', 'dark', 'projector']) {
      const accent = rgb(tokenIn(values, theme, '--accent'))
      const words = rgb(tokenIn(values, theme, '--on-accent'))
      const tint = rgb(tokenIn(values, theme, mixed?.[1] ?? ''))
      const share = Number(mixed?.[2]) / 100
      const under = tint.map((channel, at) => channel * share + accent[at]! * (1 - share))

      expect(contrast(words, accent), `${theme}, the words of the pill`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(words, under), `${theme}, the count`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('draws an icon at one of four sizes', () => {
    const found = Object.entries(components).flatMap(([path, text]) =>
      [...(text ?? '').matchAll(/size=\{(\d+)\}/g)].filter(([, size]) => !ICON_SIZES.includes(Number(size)) && !MARKS_ON_A_BLOCK.test(path)).map(() => path),
    )
    expect(found).toEqual([])
  })
})
