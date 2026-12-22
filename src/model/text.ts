/*
 * How wide text is, and where a line breaks. The canvas and the exported picture both lay a block's
 * words out from here, so a block reads the same in both.
 *
 * A file or a test has no font to ask, so every width is an estimate: as wide as the letter is in
 * the widest of the usual interface fonts, and never narrower than it really is. A line that fits
 * the estimate therefore fits the block, whatever font the diagram is opened with.
 */

/** Characters that are alike in width, and how wide they are, in thousandths of the font size. */
const ALIKE: readonly (readonly [characters: string, thousandths: number])[] = [
  [' |', 280],
  ['ijl', 275],
  ['I·', 300],
  ["'\\.,:;/", 325],
  ['!', 340],
  ['f', 390],
  ['t', 395],
  ['()[]{}', 410],
  ['r', 415],
  ['*-', 480],
  ['1', 490],
  ['`', 505],
  ['"', 535],
  ['?', 540],
  ['vz', 565],
  ['acxJ', 575],
  ['ek', 585],
  ['FL', 585],
  ['7', 590],
  ['E_', 610],
  ['nou', 610],
  ['h', 615],
  ['2', 625],
  ['gpq', 630],
  ['db', 635],
  ['+<=>#^~', 655],
  ['T', 650],
  ['PS', 660],
  ['03569', 665],
  ['48', 670],
  ['RZ', 675],
  ['B', 680],
  ['Y', 685],
  ['K', 690],
  ['V', 700],
  ['AX', 710],
  ['C&', 730],
  ['D', 740],
  ['U', 750],
  ['GN', 755],
  ['H', 765],
  ['OQ', 780],
  ['w', 820],
  ['M', 890],
  ['m', 910],
  ['@', 925],
  ['%', 995],
  ['W', 990],
]

const ofChar = new Map([...ALIKE.flatMap(([characters, thousandths]) => [...characters].map((char) => [char, thousandths] as const))])

/** How much wider the lines a block is given may be than what was measured, in a heavier weight or an older font. */
const WEIGHT = 1.0

/** How wide a letter is that the table does not know: most alphabets are no wider than ours. */
const OTHER = 700

/** How wide a letter from East Asia, or a symbol such as an emoji, is: a square. */
const SQUARE = 1000

/** The codes East Asian writing starts at. Everything from here that is not in an alphabet below is a square. */
const EAST_ASIA = 0x2e80

/** A letter from East Asia, or an emoji, which takes a square of its own. */
function isSquare(code: number): boolean {
  return code >= EAST_ASIA || (code >= 0x1100 && code <= 0x115f) || code >= 0x1f000
}

/** Splits text into the characters a reader sees, so an accented letter or an emoji with a mark is measured once. */
const segmenter = new Intl.Segmenter('en', { granularity: 'grapheme' })

/** How wide one character is, in thousandths of the font size. */
function thousandths(code: number): number {
  return ofChar.get(String.fromCodePoint(code)) ?? (isSquare(code) ? SQUARE : OTHER)
}

/** How wide a piece of text is, in canvas units, at a font size. */
export function textWidth(text: string, size: number): number {
  let total = 0
  for (const { segment } of segmenter.segment(text)) {
    let widest = 0
    // A character made of several marks, such as an emoji with a skin tone, is as wide as its widest part.
    for (const char of segment) widest = Math.max(widest, thousandths(char.codePointAt(0) ?? 0))
    total += widest
  }
  return (total * WEIGHT * size) / 1000
}

/** Returns how wide a text is at a font size. */
export type MeasureText = (text: string, size: number) => number

/** What joins the parts of a summary. It goes with the part after it, and is dropped where a line breaks. */
const SEPARATORS = new Set(['·', '•'])

/** A piece of a text that fits a line, as it follows another piece on a line and as it starts one. */
type Piece = { after: string; first: string }

/**
 * The pieces of a text that each fit a line: its words, and a word too long for a line broken
 * where it stops fitting. A separator is joined to the piece after it, which goes without it
 * when it starts a line.
 */
function pieces(text: string, size: number, width: number, measure: MeasureText): Piece[] {
  const words: string[] = []
  for (const word of text.split(/\s+/).filter((word) => word !== '')) {
    let rest = [...word]
    while (rest.length > 1 && measure(rest.join(''), size) > width) {
      let take = 1
      while (take < rest.length && measure(rest.slice(0, take + 1).join(''), size) <= width) take += 1
      words.push(rest.slice(0, take).join(''))
      rest = rest.slice(take)
    }
    if (rest.length > 0) words.push(rest.join(''))
  }

  const out: Piece[] = []
  for (const [index, word] of words.entries()) {
    // The word after a separator has gone with it.
    if (SEPARATORS.has(words[index - 1] ?? '')) continue
    const next = words[index + 1]
    if (next !== undefined && SEPARATORS.has(word)) out.push({ after: `${word} ${next}`, first: next })
    else out.push({ after: word, first: word })
  }
  return out
}

/**
 * A text with an ellipsis where its end had to be left out to be no wider than `width`. Nothing is
 * left out where it already is that narrow.
 */
export function cutWithEllipsis(text: string, size: number, width: number, measure: MeasureText = textWidth): string {
  let end = text
  while (end !== '' && measure(`${end}…`, size) > width) end = [...end].slice(0, -1).join('').trimEnd()
  return `${end}…`
}

/**
 * The lines a text breaks into within a width: as many words as fit on each, and never more than
 * `most`. What does not fit the last of them ends with an ellipsis. Where a line breaks at the
 * separator between two parts, the separator is left out, so that no line ends in a bare dot.
 * `measure` is the estimate unless a caller with the font on hand gives its own.
 */
export function wrapText(text: string, size: number, width: number, most = Number.POSITIVE_INFINITY, measure: MeasureText = textWidth): string[] {
  if (text.trim() === '') return []

  const lines: string[] = []
  for (const piece of pieces(text, size, width, measure)) {
    const last = lines.at(-1)
    if (last === undefined || measure(`${last} ${piece.after}`, size) > width) lines.push(piece.first)
    else lines[lines.length - 1] = `${last} ${piece.after}`
  }

  if (lines.length <= most) return lines
  const kept = lines.slice(0, most)
  kept[most - 1] = cutWithEllipsis(kept.at(-1) ?? '', size, width, measure)
  return kept
}

/**
 * The lines a text is set on within a width when no word may be broken, as on a connection, where
 * a word in two reads as two: broken where a space comes, as `wrapText` does, and a word too wide
 * for a line kept whole on a line of its own. Never more than `most` lines. Where words are left
 * out, or a line is wider than the width because its one word is, that line ends with an ellipsis,
 * and `whole` says so.
 */
export function wrapWholeWords(text: string, size: number, width: number, most: number): { lines: string[]; whole: boolean } {
  if (text.trim() === '') return { lines: [], whole: true }

  // Measured against a line no narrower than its widest word, no word is broken.
  const widest = Math.max(...text.split(/\s+/).map((word) => textWidth(word, size)))
  const all = wrapText(text, size, Math.max(width, widest))
  const lines = all.length > most ? [...all.slice(0, most - 1), all.slice(most - 1).join(' ')] : all
  const fits = (line: string) => textWidth(line, size) <= width
  return { lines: lines.map((line) => (fits(line) ? line : cutWithEllipsis(line, size, width))), whole: lines.every(fits) }
}
