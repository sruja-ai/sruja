import { describe, expect, it } from 'vitest'

/*
 * An invisible character once slipped into a source file and nothing noticed: it compiled, the
 * tests passed, and tools began to treat the file as binary. This reads the sources as text and
 * holds them to plain, visible characters, and to a name on every form field.
 */

// Every source file, as text. Read at build time, so this test needs nothing from the file system.
const sources = import.meta.glob<string>(['./**/*.ts', './**/*.tsx', './**/*.css'], { eager: true, query: '?raw', import: 'default' })

/** A control character other than tab, newline and carriage return, or the mark of a byte that was not UTF-8. */
function invisible(text: string): boolean {
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (code === 0xfffd || (code < 32 && code !== 9 && code !== 10 && code !== 13)) return true
  }
  return false
}

/** The lines on which a form field is written with neither an id nor a name. */
function namelessFields(text: string): number[] {
  const lines: number[] = []
  const opening = /<(?:input|select|textarea)\b/g
  for (let at = opening.exec(text); at !== null; at = opening.exec(text)) {
    // The tag runs on to the > that closes it, past any expression held in braces inside it, which may hold a > of its own.
    let held = 0
    let end = opening.lastIndex
    for (; end < text.length; end++) {
      if (text[end] === '{') held++
      else if (text[end] === '}') held--
      else if (text[end] === '>' && held === 0) break
    }
    if (!/\s(?:id|name)=/.test(text.slice(at.index, end + 1))) lines.push(text.slice(0, at.index).split('\n').length)
  }
  return lines
}

describe('the sources', () => {
  it('hold no invisible characters, which make tools treat a file as binary', () => {
    const spoiled = Object.entries(sources).filter(([, text]) => invisible(text)).map(([path]) => path)

    expect(spoiled).toEqual([])
  })

  // A browser lists a field with neither an id nor a name as a fault of the page. Nothing else in the tests sees the form as it is
  // drawn, so the sources are read for it.
  it('give every form field an id or a name', () => {
    const nameless = Object.entries(sources).flatMap(([path, text]) => namelessFields(text).map((line) => `${path}:${line}`))

    expect(nameless).toEqual([])
  })
})
