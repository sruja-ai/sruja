import { GROUP_NAME_SIZE } from '../model/groups.ts'
import type { Rect } from '../model/groups.ts'
import type { Band } from '../model/layers.ts'
import { textWidth } from '../model/text.ts'

/*
 * Where the name of each layer band is written. The bands themselves are worked out in the model,
 * from where the blocks are; this is only where their names go on the canvas.
 */

/** The name is written inside its band: in from the left edge, with its baseline this far down from the top. Its line is `ascent` above the baseline and `descent` under it, as a 12 px line is 15 tall. A band leaves 28 between its edge and the blocks it is drawn round, and the whole line ends inside that (23 + 3), so no letter touches a block at the edge of that room. */
export const BAND_NAME = { inset: 18, baseline: 23, ascent: 12, descent: 3, gap: 6 } as const

/** How far each letter of the name is set from the next, as the canvas writes it. */
const LETTER_SPACING = 0.05 * GROUP_NAME_SIZE

/** The box a band's name takes up on the canvas. */
export type BandLabel = Rect & {
  /** True when the name is written up to its right edge rather than from its left one. */
  atEnd: boolean
}

/** How wide a layer's name is, as the canvas writes it: in capitals, each letter set a little from the next. */
export function bandNameWidth(name: string): number {
  const capitals = name.toUpperCase()
  return textWidth(capitals, GROUP_NAME_SIZE) + [...capitals].length * LETTER_SPACING
}

const overlaps = (a: Rect, b: Rect): boolean => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/**
 * Where each band's name goes. Each is written at the top left of its own band. Where that place
 * is already taken, by the name of another band, as when two bands that run different ways both
 * begin at one corner and overlap, or by a block, as when the first block of a column sits over
 * that corner, the name goes under that one; and where the band is too short for that, at its top
 * right. `covered` are the places nothing may be written under, such as the blocks of the diagram.
 */
export function bandLabels(bands: readonly Band[], covered: readonly Rect[] = []): BandLabel[] {
  const taken: Rect[] = [...covered]
  return bands.map((band) => {
    const w = bandNameWidth(band.layer.name)
    const first = { x: band.x + BAND_NAME.inset, y: band.y + BAND_NAME.baseline - BAND_NAME.ascent, w, h: BAND_NAME.ascent + BAND_NAME.descent }
    // Under the names in its way, as far down as the lowest of them. At the other end of the band.
    const under = { ...first, y: Math.max(first.y, ...taken.filter((box) => overlaps(first, box)).map((box) => box.y + box.h + BAND_NAME.gap)) }
    const end = { ...first, x: band.x + band.w - BAND_NAME.inset - w }
    const clear = (box: Rect): boolean => !taken.some((other) => overlaps(box, other))

    let place = first
    if (!clear(first)) {
      // Under, when that is still inside the band and over nothing else.
      if (under.y + under.h <= band.y + band.h && clear(under)) place = under
      // At the other end, when there is room for the name there and nothing in the way.
      else if (end.x >= first.x && clear(end)) place = end
    }
    taken.push(place)
    return { ...place, atEnd: place === end }
  })
}
