import { rectOf } from '../model/groups.ts'
import { besideBlock, clearAt } from '../model/overlaps.ts'
import type { PackManifest } from '../packs/types.ts'
import type { AnchorSide, EdgeLayout, Model } from '../model/types.ts'
import { positionToSide } from './manualRouting.ts'
import { port } from './routeHelpers.ts'

const PORT_GAP = 80

/** Computes the initial top-left spot for a new block added by clicking a directional connect port. */
export function spotFromPort(model: Model, sourceId: string, side: AnchorSide, size: { w: number; h: number }) {
  const from = rectOf(model, sourceId)
  switch (side) {
    case 'top':
      return { x: from.x + (from.w - size.w) / 2, y: from.y - PORT_GAP - size.h }
    case 'bottom':
      return { x: from.x + (from.w - size.w) / 2, y: from.y + from.h + PORT_GAP }
    case 'left':
      return { x: from.x - PORT_GAP - size.w, y: from.y + (from.h - size.h) / 2 }
    case 'right':
      return { x: from.x + from.w + PORT_GAP, y: from.y + (from.h - size.h) / 2 }
  }
}

/** Returns an initial `from` anchor pin only when the chosen port differs from the auto-facing side. */
export function layoutForPort(
  model: Model,
  sourceId: string,
  targetBox: { x: number; y: number; w: number; h: number },
  side?: AnchorSide,
): EdgeLayout | undefined {
  if (!side) return undefined
  const autoSide = positionToSide(port(rectOf(model, sourceId), targetBox).side)
  return side !== autoSide ? { from: { side, offset: 0.5 } } : undefined
}

/** Resolves where a new block added via Quick Add should land (respecting a directional port click). */
export function resolveQuickAddSpot(
  model: Model,
  packs: readonly PackManifest[],
  type: string,
  name: string,
  size: { w: number; h: number },
  request: { droppedType?: string; connectFrom?: string; connectFromSide?: AnchorSide },
  joinsId: string | undefined,
  inside: { x: number; y: number } | undefined,
  centre: { x: number; y: number } | undefined,
): { x: number; y: number } | undefined {
  if (inside) return inside
  if (request.droppedType) return centre
  if (centre && joinsId === request.connectFrom) return clearAt(model, centre, size)
  if (joinsId && request.connectFromSide && request.connectFromSide !== 'right' && joinsId === request.connectFrom) {
    return clearAt(model, spotFromPort(model, joinsId, request.connectFromSide, size), size)
  }
  return joinsId ? besideBlock(model, joinsId, type, packs, name) : undefined
}
