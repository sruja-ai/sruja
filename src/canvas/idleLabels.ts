import { boxHolds, boxesOverlap } from './labelBoxes.ts'
import { flattened } from './edgeCurves.ts'
import type { FloatingLabelTarget, PlacedFloatingLabel, ScreenRect } from './floatingLabels.ts'

const CLEARANCE = 6

/** Reserve the strokes of a routed connection, leaving the empty space inside its bends available. */
export function connectionBoxes(d: string, zoom: number, x: number, y: number): ScreenRect[] {
  const points = flattened(d)
  const boxes: ScreenRect[] = []
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!
    const b = points[i]!
    const dx = (b.x - a.x) * zoom
    const dy = (b.y - a.y) * zoom
    // Split long diagonals into short pieces. Horizontal and vertical lines require just one box.
    const pieces = Math.min(64, Math.max(1, Math.ceil(Math.min(Math.abs(dx), Math.abs(dy)) / 12)))
    for (let n = 0; n < pieces; n++) {
      boxes.push({
        x: x + a.x * zoom + (n * dx + Math.min(0, dx)) / pieces,
        y: y + a.y * zoom + (n * dy + Math.min(0, dy)) / pieces,
        w: Math.abs(dx) / pieces,
        h: Math.abs(dy) / pieces,
      })
    }
  }
  return boxes
}

/** Near the viewport edge a name may shift, but its middle must still point at the block. */
function nearby({ rect, labelW: w, labelH: h }: FloatingLabelTarget, bounds: ScreenRect): ScreenRect[] {
  const cx = rect.x + rect.w / 2
  const cy = rect.y + rect.h / 2
  const x = Math.max(bounds.x, Math.min(cx - w / 2, bounds.x + bounds.w - w))
  const y = cy - h / 2
  const choices: ScreenRect[] = []
  if (Math.abs(x + w / 2 - cx) <= rect.w / 2) {
    choices.push({ x, y: rect.y - h - CLEARANCE, w, h }, { x, y: rect.y + rect.h + CLEARANCE, w, h })
  }
  choices.push({ x: rect.x + rect.w + CLEARANCE, y, w, h }, { x: rect.x - w - CLEARANCE, y, w, h })
  return choices
}

/** Omit automatic names that would need the distant or crowded fallback used for a requested name. */
export function placeIdleLabels(
  targets: readonly FloatingLabelTarget[],
  obstacles: readonly ScreenRect[],
  groups: readonly ScreenRect[],
  bounds: ScreenRect,
): PlacedFloatingLabel[] {
  const results: PlacedFloatingLabel[] = []
  for (const target of targets) {
    const placed = nearby(target, bounds).find((box) =>
      boxHolds(bounds, box) &&
      !obstacles.some((other) => other !== target.rect && boxesOverlap(box, other, CLEARANCE)) &&
      !results.some((item) => boxesOverlap(box, item.placed, CLEARANCE)) &&
      groups.every((group) => boxHolds(group, target.rect) ? boxHolds(group, box) : !boxesOverlap(box, group)),
    )
    if (placed) results.push({ ...target, placed })
  }
  return results
}
