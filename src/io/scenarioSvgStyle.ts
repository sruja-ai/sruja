import type { ExportColours } from './exports.ts'

/*
 * The `<style>` of a scenario file: what rests where, what a viewer's reduced-motion setting is
 * answered by, and the dark rules an auto look adds. The reduced-motion rules are generated from
 * the records each animation wrote, so nothing that moves is left unfrozen by an oversight.
 */

/** What one animated property rests at: the element it sits on, the property, and the value it keeps when nothing moves it. */
export type Reset = { selector: string; property: string; resting: string }

/**
 * The `<style>` element of the file. The still caption stays hidden until reduced motion asks for
 * it; every recorded property is frozen with the value it rests at, and the groups that play a
 * step stand down; and, for an auto look, the classes the picture answers to turn dark with the
 * viewer's own appearance.
 */
export function styleElement(records: readonly Reset[], dark: ExportColours | null, autoDark: boolean): string {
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
  if (autoDark && dark !== null) {
    lines.push(
      '@media (prefers-color-scheme: dark) {',
      `  .background { fill: ${dark.canvas}; }`,
      `  .block { fill: ${dark.panel}; stroke: ${dark.line}; }`,
      '  .legend text { fill: ' + dark.ink + '; }',
      '}',
    )
  }
  return `<style>\n${lines.join('\n')}\n</style>`
}
