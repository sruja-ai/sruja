import { describe, expect, it } from 'vitest'

/*
 * The brief is exact about words: compliance-related content is guidance only, and no screen or
 * export may use "compliant", "pass" or "fail". This reads the sources and holds them to it.
 *
 * Two places are left out on purpose. The core rules ask the brief's own questions, such as
 * "What happens if the primary fails?": there the word is about a database, not a verdict on a
 * design. And test files quote the words in order to check them.
 */

const BANNED = /\b(compliant|pass|passes|passed|fail|fails|failed|failure)\b/i

// Every source file, as text. Read at build time, so this test needs nothing from the file system.
const sources = import.meta.glob<string>(['./**/*.ts', './**/*.tsx', './**/*.css', '!./**/*.test.ts'], {
  eager: true,
  query: '?raw',
  import: 'default',
})

const guarded = Object.entries(sources).filter(([path]) => !path.startsWith('./packs/core/') && !path.startsWith('./rules/'))

describe('the wording', () => {
  it('looks at every screen, panel and pack, and leaves out only what is allowed to quote the words', () => {
    expect(guarded.length).toBeGreaterThan(40)
    // A file that was read as nothing checks nothing. The style sheets once were, without anyone noticing.
    for (const [path, text] of guarded) expect(text.length, path).toBeGreaterThan(0)
    expect(guarded.map(([path]) => path)).toEqual(
      expect.arrayContaining(['./App.tsx', './panels/Inspector.tsx', './canvas/nodes.css', './canvas/tools.css', './canvas/present.css', './packs/healthcareIndia/manifest.ts']),
    )
  })

  it('never calls a design compliant, or says it passes or fails', () => {
    const offenders = guarded.flatMap(([path, text]) =>
      text
        .split('\n')
        .map((line, index) => ({ place: `${path}:${index + 1}`, line }))
        .filter(({ line }) => BANNED.test(line))
        .map(({ place, line }) => `${place}: ${line.trim()}`),
    )

    expect(offenders).toEqual([])
  })
})
