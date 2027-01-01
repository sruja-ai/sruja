import { describe, expect, it } from 'vitest'
import { GROUP_KINDS } from '../model/groups.ts'

/*
 * The look is defined once, in tokens.css, and the themes follow it. These hold them to that: each
 * theme sets the same colours, the colours that carry words can be read on what is behind them,
 * a connection can be followed, and the two lightest greys stay on lines and icons.
 */

// Every style sheet, as text. Read at build time, so this test needs nothing from the file system.
const sheets = import.meta.glob<string>(['./*.css', '../canvas/**/*.css', '../panels/**/*.css'], {
  eager: true,
  query: '?raw',
  import: 'default',
})
const sheet = (file: string) => Object.entries(sheets).find(([path]) => path.endsWith(file))?.[1] ?? ''
/** A sheet the split has parted, as the page reads it: its parts, in the order the page loads them. */
const whole = (files: readonly string[]): string => files.map(sheet).join('\n')

type Colour = { r: number; g: number; b: number; a: number }
type Theme = Record<string, string>

/** What each theme sets, read from tokens.css: the usual block, and the two that replace it. */
function themesOf(css: string): Record<string, Theme> {
  const themes: Record<string, Theme> = {}
  for (const [, head, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const name = /\[data-theme='(\w+)'\]/.exec(head ?? '')?.[1] ?? 'light'
    themes[name] = {
      ...themes[name],
      ...Object.fromEntries([...(body ?? '').matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, key, value]) => [key!, value!.trim()])),
    }
  }
  return themes
}

/** A colour as the tokens write it: "#rrggbb", or "rgba(r, g, b, a)" for one that lets some light through. */
function colourOf(value: string): Colour {
  if (value.startsWith('#')) return { r: Number.parseInt(value.slice(1, 3), 16), g: Number.parseInt(value.slice(3, 5), 16), b: Number.parseInt(value.slice(5, 7), 16), a: 1 }
  const [r = 0, g = 0, b = 0, a = 1] = value.match(/[\d.]+/g)?.map(Number) ?? []
  return { r, g, b, a }
}

/** How bright a colour is, from 0 for black to 1 for white. */
function luminance({ r, g, b }: Colour): number {
  const channel = (value: number) => {
    const s = value / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
}

/** From 1, for two colours alike, to 21, for black on white. */
function contrast(first: Colour, second: Colour): number {
  const a = luminance(first)
  const b = luminance(second)
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}

/** A colour that lets some of what is behind it through, as it then looks. */
function over(top: Colour, behind: Colour): Colour {
  return { r: top.r * top.a + behind.r * (1 - top.a), g: top.g * top.a + behind.g * (1 - top.a), b: top.b * top.a + behind.b * (1 - top.a), a: 1 }
}

/** The colour named, as it looks in a theme. One that lets the panel through is laid on the panel. */
function seen(theme: Theme, name: string): Colour {
  const value = colourOf(theme[name]!)
  return value.a < 1 ? over(value, colourOf(theme['panel']!)) : value
}

const themes = themesOf(sheet('tokens.css'))
const isColour = (value: string) => value.startsWith('#') || value.startsWith('rgb')
const coloursOf = (theme: Theme) => Object.keys(theme).filter((key) => isColour(theme[key]!)).toSorted()

/** Small text wants a contrast of 4.5:1 with what is behind it. */
const READABLE = 4.5

/** The surfaces anything is drawn on. A tint laid on a lighter one leaves less room for the colour that names it. */
const SURFACES = ['panel', 'raised', 'panel-quiet', 'canvas']

/** A colour that carries words, and what it is read on. */
const WORDS: readonly (readonly [fore: string, back: string])[] = [
  ['ink-900', 'panel'],
  ['ink-900', 'canvas'],
  ['ink-700', 'panel'],
  ['ink-500', 'panel'],
  ['ink-500', 'canvas'],
  ['ink-500', 'panel-quiet'],
  ['accent', 'panel'],
  ['accent-strong', 'panel'],
  ['high', 'panel'],
  ['warn', 'panel'],
  ['info', 'panel'],
  ['high', 'high-soft'],
  ['warn', 'warn-soft'],
  ['info', 'info-soft'],
  ['on-high', 'high'],
  ['on-warn', 'warn'],
  ['on-accent', 'accent'],
  ['toast-text', 'toast-bg'],
  ['link-strong', 'canvas'],
]

describe('the themes', () => {
  it('are three: the usual one, and the two that replace it', () => {
    expect(Object.keys(themes).toSorted()).toEqual(['dark', 'light', 'projector'])
  })

  it('each set every colour, and none of their own, so no theme falls back to the wrong one', () => {
    const usual = coloursOf(themes.light!)
    expect(usual.length).toBeGreaterThan(30)
    // A file that was read as nothing checks nothing, so each one is made sure of.
    for (const file of Object.keys(sheets)) expect(sheets[file]?.length, file).toBeGreaterThan(100)
    expect(coloursOf(themes.dark!)).toEqual(usual)
    expect(coloursOf(themes.projector!)).toEqual(usual)
  })

  it('give every kind of group a colour of its own, which the canvas takes from the token of that kind', () => {
    for (const [name, theme] of Object.entries(themes)) {
      const own = GROUP_KINDS.map((kind) => theme[`group-${kind}`])
      expect(own.every(Boolean), name).toBe(true)
      // Two kinds of one colour could not be told apart in the legend.
      expect(new Set(own).size, name).toBe(GROUP_KINDS.length)
    }
    for (const kind of GROUP_KINDS) {
      expect(whole(['nodes.css', 'tools.css', 'present.css'])).toMatch(new RegExp(`\\.group--${kind}\\s*\\{[^}]*--group:\\s*var\\(--group-${kind}\\)`))
    }
  })

  it('keep what carries words readable on what is behind it', () => {
    expect(Object.keys(themes)).toHaveLength(3)
    for (const [name, theme] of Object.entries(themes)) {
      for (const [fore, back] of WORDS) {
        expect(contrast(seen(theme, fore), seen(theme, back)), `${name}: ${fore} on ${back}`).toBeGreaterThanOrEqual(READABLE)
      }
    }
  })

  it('keep a colour readable on its own tint, whichever surface the tint is laid on', () => {
    expect(Object.keys(themes)).toHaveLength(3)
    for (const [name, theme] of Object.entries(themes)) {
      for (const surface of SURFACES) {
        const under = colourOf(theme[surface]!)
        for (const colour of ['high', 'warn', 'info']) {
          const tint = over(colourOf(theme[`${colour}-soft`]!), under)
          expect(contrast(colourOf(theme[colour]!), tint), `${name}: ${colour} on its tint over ${surface}`).toBeGreaterThanOrEqual(READABLE)
        }
        for (const colour of ['ink-500', 'accent-strong']) {
          expect(contrast(colourOf(theme[colour]!), under), `${name}: ${colour} on ${surface}`).toBeGreaterThanOrEqual(READABLE)
        }
      }
    }
  })

  it('draw a connection so that it can be followed', () => {
    expect(Object.keys(themes)).toHaveLength(3)
    for (const [name, theme] of Object.entries(themes)) {
      expect(contrast(seen(theme, 'link'), seen(theme, 'canvas')), name).toBeGreaterThanOrEqual(3)
      expect(contrast(seen(theme, 'link-arrow'), seen(theme, 'canvas')), name).toBeGreaterThanOrEqual(3)
    }
  })
})

describe('where each theme applies', () => {
  it('gives the light tokens to an element that carries the light theme by name, so a probe under a dark editor reads light', () => {
    // The head of the block that sets the canvas: the usual root, and an element marked light.
    const head = /([^{}]+)\{[^{}]*--canvas:/.exec(sheet('tokens.css'))?.[1] ?? ''
    expect(head).toContain(':root')
    expect(head).toContain("[data-theme='light']")
    // The dark theme replaces itself by name alone, as it always has.
    expect(sheet('tokens.css')).toMatch(/\[data-theme='dark'\]\s*\{[^{}]*--canvas:/s)
  })
})

describe('the two lightest greys', () => {
  it('leave an icon drawn in the darker one visible on every surface', () => {
    for (const [name, theme] of Object.entries(themes)) {
      for (const surface of SURFACES) {
        expect(contrast(colourOf(theme['ink-400']!), colourOf(theme[surface]!)), `${name}: ink-400 on ${surface}`).toBeGreaterThanOrEqual(3)
      }
    }
  })

  it('are for lines, icons and controls that cannot be used, never for words', () => {
    // In the light theme, ink-400 on a panel is 3.5:1, which is too faint to read.
    const allowed = new Set(['.icon-button:disabled', '.palette__grip', '.topbar__diagram svg', '.empty-state__icon', '.challenge__goal svg', '.form-section__fold svg'])
    const users = new Set<string>()
    for (const css of Object.values(sheets)) {
      for (const [, head, body] of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        // A comment in front of a selector is not part of it.
        const selector = (head ?? '').replace(/\/\*.*?\*\//gs, '').split(/\s+/).filter(Boolean).join(' ')
        if (/(?<![\w-])color: var\(--ink-(?:300|400)\)/.test(body ?? '')) users.add(selector)
      }
    }

    expect([...users].toSorted()).toEqual([...allowed].toSorted())
  })
})

describe('every custom property a sheet uses', () => {
  it('is defined somewhere, so a colour never silently falls back to inheritance', () => {
    const defined = new Set<string>()
    const used = new Map<string, string>()
    for (const [file, css] of Object.entries(sheets)) {
      for (const match of css.matchAll(/(--[\w-]+)\s*:/g)) {
        if (match[1]) defined.add(match[1])
      }
      // A var with a fallback is deliberate; only ones that must resolve are checked. The name is read to its end, and what
      // follows it is a comma or the bracket: read to a comma instead, as "--zoo" was out of "var(--zoom, 1)", it names nothing.
      for (const match of css.matchAll(/var\(\s*(--[\w-]+)\s*([,)])/g)) {
        const name = match[1]
        if (name && match[2] === ')' && !used.has(name)) used.set(name, file)
      }
    }
    // Template-built names (var(--group-${kind})) are resolved at run time against the group tokens.
    const dynamic = /^--group-$/
    const missing = [...used.keys()].filter((name) => !defined.has(name) && !dynamic.test(name)).toSorted()

    expect(missing).toEqual([])
  })
})
