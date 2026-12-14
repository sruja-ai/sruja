import { describe, expect, it } from 'vitest'

/*
 * A browser set to block what sites keep throws at the reading of its storages themselves, before any care taken around a
 * call to one of them. So each is read in one place that expects it, `readStorage`, and everywhere else stands behind it.
 * This reads the sources and holds them to that. Until 12 December the reading was the default of every function that
 * saves, and in such a browser the app stayed on "Restoring your diagram…" for good.
 */

const sources = import.meta.glob<string>(['../**/*.ts', '../**/*.tsx', '!../**/*.test.ts', '!../**/*.test.tsx', '!../testing/**'], {
  eager: true,
  query: '?raw',
  import: 'default',
})

const GUARDED = /readStorage\(\(\) => (?:localStorage|sessionStorage)\)/
/** The words that name the storages, wherever they are written, comments aside. */
const NAMING = /\b(?:localStorage|sessionStorage)\b/
const withoutComments = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '')

describe('the browser’s storages', () => {
  it('are reached behind the guard, and nowhere else', () => {
    const reaching = Object.entries(sources).filter(([, text]) => NAMING.test(withoutComments(text ?? '')))

    expect(reaching.map(([path]) => path).sort()).toEqual(['../state/undoKeeper.ts', './storage.ts'])
    for (const [path, text] of reaching) {
      for (const line of withoutComments(text ?? '').split('\n').filter((line) => NAMING.test(line))) {
        expect(line, path).toMatch(GUARDED)
      }
    }
  })

  it('are looked for in every source, so that a file read as nothing checks nothing', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(100)
  })
})
