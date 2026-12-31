import { GROUP_KINDS } from '../model/groups.ts'
import type { ExportColours } from './exports.ts'

/*
 * The `<style>` of a scenario file: what rests where, what a viewer's reduced-motion setting is
 * answered by, and the dark rules an auto look adds. The reduced-motion rules are generated from
 * the records each animation wrote, so nothing that moves is left unfrozen by an oversight.
 */

/** What one animated property rests at: the element it sits on, the property, and the value it keeps when nothing moves it. */
export type Reset = { selector: string; property: string; resting: string }

/**
 * The dark rules of an auto look: one for each colour the picture and the file's own words draw,
 * in the classes and attributes they are drawn with, so a dark-mode viewer reads the whole file.
 * They are plain rules — an animated value still wins over them, so a travelled connection keeps
 * its accent stroke while the dot is on it. A note's tint is a block type's own colour, which
 * does not change with the theme, so only its words are swapped here.
 */
function darkRules(colours: ExportColours, dark: ExportColours): string[] {
  const rules = [
    `  .background { fill: ${dark.canvas}; }`,
    `  .block { fill: ${dark.panel}; stroke: ${dark.line}; }`,
    `  g[stroke="${colours.line}"] { stroke: ${dark.line}; }`,
    `  .link { stroke: ${dark.link}; }`,
    `  [data-block] text[fill="${colours.ink}"] { fill: ${dark.ink}; }`,
    `  [data-block] text[fill="${colours.inkSoft}"] { fill: ${dark.inkSoft}; }`,
    `  .link-words[fill="${colours.linkWords}"] { fill: ${dark.linkWords}; }`,
    `  .link-words[fill="${colours.inkSoft}"] { fill: ${dark.inkSoft}; }`,
    `  .legend text { fill: ${dark.ink}; }`,
    `  .legend .legend-title { fill: ${dark.inkSoft}; }`,
    `  .legend-line path { stroke: ${dark.link}; }`,
    `  .opens circle { fill: ${dark.accentSoft}; stroke: ${dark.canvas}; }`,
    `  .opens path { stroke: ${dark.accent}; }`,
    `  .anim-caption text[fill="${colours.ink}"] { fill: ${dark.ink}; }`,
    `  .anim-caption text[fill="${colours.inkSoft}"] { fill: ${dark.inkSoft}; }`,
    `  .anim-still text { fill: ${dark.inkSoft}; }`,
  ]
  for (const kind of GROUP_KINDS) {
    const light = colours.groups[kind]
    const over = dark.groups[kind]
    rules.push(`  .group[fill="${light}"], .group[stroke="${light}"] { fill: ${over}; stroke: ${over}; }`)
    rules.push(`  .legend-group rect[fill="${light}"], .legend-group rect[stroke="${light}"] { fill: ${over}; stroke: ${over}; }`)
    rules.push(`  [data-block] text[fill="${light}"] { fill: ${over}; }`)
  }
  return rules
}

/**
 * The `<style>` element of the file. The still caption stays hidden until reduced motion asks for
 * it; every recorded property is frozen with the value it rests at, and the groups that play a
 * step stand down; and, for an auto look, the classes and attributes the picture answers to turn
 * dark with the viewer's own appearance.
 */
export function styleElement(records: readonly Reset[], colours: ExportColours, dark: ExportColours | null, autoDark: boolean): string {
  const frozen = new Map<string, string>()
  for (const { selector, property, resting } of records) {
    const key = `${selector}|${property}`
    if (!frozen.has(key)) frozen.set(key, `  ${selector} { ${property}: ${resting} !important; }`)
  }
  const lines = [
    '.anim-still { display: none; }',
    '@media (prefers-reduced-motion: reduce) {',
    ...frozen.values(),
    '  .anim-step, .anim-dot, .anim-caption, .anim-clock-fill { display: none; }',
    '  .anim-still { display: inline; }',
    '}',
  ]
  if (autoDark && dark !== null) lines.push('@media (prefers-color-scheme: dark) {', ...darkRules(colours, dark), '}')
  return `<style>\n${lines.join('\n')}\n</style>`
}
