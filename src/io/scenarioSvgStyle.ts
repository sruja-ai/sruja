import { GROUP_KINDS } from '../model/groups.ts'
import type { ExportColours } from './exports.ts'

/*
 * The `<style>` of a scenario file: what rests where, what a viewer's reduced-motion setting is
 * answered by, and the dark rules an auto look adds. The reduced-motion rules are generated from
 * the records each animation wrote, so nothing that moves is left unfrozen by an oversight.
 */

/** What one animated property rests at: the element it sits on, the property, and the value it keeps when nothing moves it. */
export type Reset = { selector: string; property: string; resting: string }

/** The colours of the cross and of the break, for each look. */
export const DANGER: Record<'light' | 'dark', { cross: string; onCross: string; warn: string }> = {
  light: { cross: '#c8324a', onCross: '#ffffff', warn: '#9a5700' },
  dark: { cross: '#f78a9b', onCross: '#0f1218', warn: '#e3a548' },
}

/** The one writer of animation: it returns the `<animate>` markup and records what rests where, so the reduced-motion block freezes exactly what moves. */
export type Writer = (selector: string, property: string, values: string, keyTimes: string, calcMode: 'discrete' | 'linear', resting: string, target?: string) => string

/** The key frames of a property that turns at breakpoints and holds its resting value between them. */
export type Keys = (breaks: readonly (readonly [at: number, value: string])[], resting: string) => { values: string; keyTimes: string }

/** The animate that shows a group of one step only inside that step's window of the clip. */
export function hiddenStep(write: Writer, keys: Keys, selector: string, step: { startMs: number; holdMs: number }): string {
  const { values, keyTimes } = keys([[step.startMs, '1'], [step.startMs + step.holdMs, '0']], '0')
  return write(selector, 'opacity', values, keyTimes, 'discrete', '1')
}

/**
 * The dark rules of an auto look: one for each colour the picture and the file's own words draw,
 * in the classes and attributes they are drawn with, so a dark-mode viewer reads the whole file.
 * They are plain rules — an animated value still wins over them. A note's tint is a block type's
 * own colour, which does not change with the theme, so only its words are swapped here. Each is
 * a selector and the declarations it carries; the sheet puts the file's own scope in front of
 * every selector, so two files on one page never colour each other.
 */
function darkRules(colours: ExportColours, dark: ExportColours, prefix: string): Array<[selector: string, declarations: string]> {
  const rules: Array<[string, string]> = [
    ['.background', `fill: ${dark.canvas}`],
    ['.block', `fill: ${dark.panel}; stroke: ${dark.line}`],
    [`g[stroke="${colours.line}"]`, `stroke: ${dark.line}`],
    ['.link', `stroke: ${dark.link}`],
    [`[data-block] text[fill="${colours.ink}"], [data-group] text[fill="${colours.ink}"]`, `fill: ${dark.ink}`],
    [`[data-block] text[fill="${colours.inkSoft}"], [data-group] text[fill="${colours.inkSoft}"]`, `fill: ${dark.inkSoft}`],
    [`.link-words[fill="${colours.linkWords}"]`, `fill: ${dark.linkWords}`],
    [`.link-words[fill="${colours.inkSoft}"]`, `fill: ${dark.inkSoft}`],
    ['.legend text', `fill: ${dark.ink}`],
    ['.legend .legend-title', `fill: ${dark.inkSoft}`],
    ['.legend-line path', `stroke: ${dark.link}`],
    ['.opens circle', `fill: ${dark.accentSoft}; stroke: ${dark.canvas}`],
    ['.opens path', `stroke: ${dark.accent}`],
    [`.anim-caption text[fill="${colours.ink}"]`, `fill: ${dark.ink}`],
    [`.anim-caption text[fill="${colours.inkSoft}"]`, `fill: ${dark.inkSoft}`],
    ['.anim-still text', `fill: ${dark.inkSoft}`],
    // The parts of the animation, each in its dark counterpart: the line drawn over a travelled
    // connection, both arrows of the file, the outlines, the cross, the break and the word again
    // with the ground behind its halo, the dots both ways, and the disc and hands of the clock.
    [`[id="${prefix}arrow"] path`, `fill: ${dark.link}; stroke: ${dark.link}`],
    [`[id="${prefix}arrowA"] path`, `fill: ${dark.accent}; stroke: ${dark.accent}`],
    ['.anim-travel-line', `stroke: ${dark.accent}`],
    ['.anim-outline', `stroke: ${dark.accent}`],
    ['.anim-cross circle', `fill: ${DANGER.dark.cross}`],
    ['.anim-cross text', `fill: ${DANGER.dark.onCross}`],
    ['.anim-break', `stroke: ${DANGER.dark.warn}`],
    ['.anim-again text', `fill: ${dark.accent}; stroke: ${dark.canvas}`],
    [`.anim-dot circle[fill="${colours.accent}"]`, `fill: ${dark.accent}; stroke: ${dark.panel}`],
    [`.anim-dot circle[fill="${colours.panel}"]`, `fill: ${dark.panel}; stroke: ${dark.accent}`],
    ['.anim-clock circle', `fill: ${dark.panel}; stroke: ${dark.accent}`],
    ['.anim-clock path', `stroke: ${dark.accent}`],
  ]
  for (const kind of GROUP_KINDS) {
    const light = colours.groups[kind]
    const over = dark.groups[kind]
    rules.push([`.group[fill="${light}"], .group[stroke="${light}"]`, `fill: ${over}; stroke: ${over}`])
    rules.push([`.legend-group rect[fill="${light}"], .legend-group rect[stroke="${light}"]`, `fill: ${over}; stroke: ${over}`])
    rules.push([`[data-block] text[fill="${light}"], [data-group] text[fill="${light}"]`, `fill: ${over}`])
  }
  return rules
}

/** The class the file's own root carries: the scenario prefix under a letter, for a hash that can begin with a digit. Two files on a page answer to their own rules alone. */
export const scopeOf = (prefix: string) => `s${prefix}`

/** What the sheet is made from: the colours it was drawn in, the dark ones beside them for an auto look, and the scope and prefix the file goes by. A still asks for no reduced-motion block, its caption standing in the open. */
export type SheetOf = { colours: ExportColours; dark: ExportColours | null; scope: string; prefix: string; still?: boolean }

/**
 * The `<style>` element of the file. Every selector begins with the file's own scope, so two
 * files inlined on one page never colour each other. For the animation, every recorded property
 * is frozen with the value it rests at, the groups that play a step stand down, and the still
 * caption waits for reduced motion to ask for it; for an auto look, the classes and attributes
 * the picture answers to turn dark with the viewer's own appearance. A sheet with nothing to say
 * is left out altogether.
 */
export function styleElement(records: readonly Reset[], what: SheetOf): string {
  const { colours, dark, scope, prefix } = what
  const at = (selector: string) => selector.split(',').map((one) => `.${scope} ${one.trim()}`).join(', ')
  const frozen = new Map<string, string>()
  for (const { selector, property, resting } of records) {
    const key = `${selector}|${property}`
    if (!frozen.has(key)) frozen.set(key, `  ${at(selector)} { ${property}: ${resting} !important; }`)
  }
  const lines: string[] = []
  if (!what.still) {
    lines.push(`${at('.anim-still')} { display: none; }`)
    lines.push('@media (prefers-reduced-motion: reduce) {')
    lines.push(...frozen.values())
    lines.push(`  ${at('.anim-step, .anim-dot, .anim-caption, .anim-clock-fill')} { display: none; }`)
    lines.push(`  ${at('.anim-still')} { display: inline; }`)
    lines.push('}')
  }
  if (dark !== null) {
    lines.push('@media (prefers-color-scheme: dark) {')
    for (const [selector, declarations] of darkRules(colours, dark, prefix)) lines.push(`  ${at(selector)} { ${declarations}; }`)
    lines.push('}')
  }
  if (lines.length === 0) return ''
  return `<style>\n${lines.join('\n')}\n</style>`
}
