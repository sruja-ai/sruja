import { fileURLToPath } from 'node:url'
import { textWidth } from '../../../src/model/text.ts'
import type { MeasureText } from '../../../src/model/text.ts'

/*
 * The one font a card is drawn in, and what it can draw. The owner chose on 2 January 2027 to keep
 * the card to English for now, so no font for other scripts is beside the service.
 */

export const CARD_FONT = { family: 'Noto Sans', file: 'NotoSans-Regular.ttf' } as const

/** Where the font is, beside the service, wherever the service runs from. */
export function fontFile(): string {
  return fileURLToPath(new URL(`../../fonts/${CARD_FONT.file}`, import.meta.url))
}

/*
 * The code points Noto Sans Regular holds, in its version 2.008, read from its character map on
 * 2 January 2027. A character outside them would be drawn as the font's empty box.
 */
const COVERED: readonly (readonly [from: number, to: number])[] = [
  [0x20, 0x7e], [0xa0, 0x377], [0x37a, 0x37f], [0x384, 0x38a], [0x38c, 0x38c], [0x38e, 0x3a1], [0x3a3, 0x3e1], [0x3f0, 0x52f],
  [0x1ab0, 0x1ac0], [0x1c80, 0x1c88], [0x1d00, 0x1df9], [0x1dfb, 0x1f15], [0x1f18, 0x1f1d], [0x1f20, 0x1f45], [0x1f48, 0x1f4d],
  [0x1f50, 0x1f57], [0x1f59, 0x1f59], [0x1f5b, 0x1f5b], [0x1f5d, 0x1f5d], [0x1f5f, 0x1f7d], [0x1f80, 0x1fb4], [0x1fb6, 0x1fc4],
  [0x1fc6, 0x1fd3], [0x1fd6, 0x1fdb], [0x1fdd, 0x1fef], [0x1ff2, 0x1ff4], [0x1ff6, 0x1ffe], [0x2000, 0x2064], [0x2066, 0x2071],
  [0x2074, 0x208e], [0x2090, 0x209c], [0x20a0, 0x20bf], [0x20f0, 0x20f0], [0x2100, 0x215f], [0x2184, 0x2184], [0x2189, 0x2189],
  [0x25cc, 0x25cc], [0x2c60, 0x2c7f], [0x2de0, 0x2e52], [0xa640, 0xa69f], [0xa700, 0xa7bf], [0xa7c2, 0xa7ca], [0xa7f5, 0xa7ff],
  [0xa92e, 0xa92e], [0xab30, 0xab6b], [0xfb00, 0xfb06], [0xfe00, 0xfe00], [0xfe20, 0xfe2f], [0xfeff, 0xfeff], [0xfffc, 0xfffd],
]

const CONTROL = /\p{Cc}/u

/** `text` with every character Noto Sans cannot draw left out and a non-breaking space opened, so the PNG card never shows an empty box in their place. */
export function drawableText(text: string): string {
  let kept = ''
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (code === 0xa0) kept += ' '
    else if (!CONTROL.test(char) && COVERED.some(([from, to]) => code >= from && code <= to)) kept += char
  }
  return kept
}

/** `text` with only control characters dropped and non-breaking spaces opened, keeping all Unicode scripts and symbols for inline HTML/SVG rendering. */
export function inlineText(text: string): string {
  let kept = ''
  for (const char of text) {
    const code = char.codePointAt(0) ?? 0
    if (code === 0xa0) kept += ' '
    else if (!CONTROL.test(char)) kept += char
  }
  return kept
}

/*
 * How wide a line of words is taken to be on the card: the editor's own estimate (src/model/text.ts)
 * with 8 % of room, because Noto Sans Regular is wider than the estimate for some characters, as
 * measured from the font on 2 January 2027: "1" by 17 %, "—" by 43 %, "…" by 13 %, "m" by 3 %.
 * Ordinary text is within 3 %. A block's own room and its clip cover what is left.
 */
export const CARD_MEASURE: MeasureText = (text, size) => textWidth(text, size) * 1.08
