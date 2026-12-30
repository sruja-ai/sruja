/*
 * Which block names stay visible at low zoom, chosen so that none overflows its own box or is written over another. Pure
 * geometry: the boxes come from zoomDetail.ts, which reads them from the page.
 */

import { boxesOverlap } from './labelBoxes.ts'
import type { LabelBox } from './labelBoxes.ts'

export type BlockNameCandidate = {
  id: string
  /** Number of connections touching this block; higher wins when two names compete. */
  connections: number
  /** The block's own box. Names must stay inside it. */
  box: LabelBox
  /** True when the chosen layout fits inside the block's own box. Placed first without extra gap. */
  fitsInBox?: boolean
  /** Single-line rendered name bounds, or null if clipped. */
  label: LabelBox | null
  /** Optional balanced two-line fallback bounds when one line does not fit. */
  wrappedLabel?: LabelBox | null
}

export type BlockNameChoice = {
  wrap: boolean
}

/**
 * Picks which block names stay visible at low zoom without overflowing their own box or
 * overlapping another shown name, a group title, a blocker badge, or a different block's box.
 * Candidates with `fitsInBox === false` are skipped. Higher connection count wins when two names
 * compete and ties break by id. If a single line does not fit, an optional two-line fallback is
 * tried.
 */
export function selectVisibleBlockNames(
  candidates: readonly BlockNameCandidate[],
  obstacles: readonly LabelBox[],
  pad = 0,
  allBlockBoxes: readonly { id: string; box: LabelBox }[] = candidates,
): Map<string, BlockNameChoice> {
  const shown = new Map<string, BlockNameChoice>()
  const placedNames: LabelBox[] = []
  const sorted = [...candidates]
    .filter((candidate) => candidate.fitsInBox !== false)
    .sort((a, b) => {
      const aFits = a.fitsInBox === true
      const bFits = b.fitsInBox === true
      if (aFits !== bFits) return aFits ? -1 : 1
      if (b.connections !== a.connections) return b.connections - a.connections
      return a.id.localeCompare(b.id)
    })

  const isClear = (id: string, rect: LabelBox, gap: number): boolean => {
    if (obstacles.some((obs) => boxesOverlap(rect, obs, gap))) return false
    if (allBlockBoxes.some((other) => other.id !== id && boxesOverlap(rect, other.box, gap))) return false
    if (placedNames.some((placed) => boxesOverlap(rect, placed, gap))) return false
    return true
  }

  for (const candidate of sorted) {
    const { id, label, wrappedLabel, fitsInBox } = candidate
    const oneLineGap = fitsInBox ? 0 : pad
    if (label && isClear(id, label, oneLineGap)) {
      shown.set(id, { wrap: false })
      placedNames.push(label)
      continue
    }
    if (wrappedLabel && isClear(id, wrappedLabel, pad)) {
      shown.set(id, { wrap: true })
      placedNames.push(wrappedLabel)
    }
  }

  return shown
}
