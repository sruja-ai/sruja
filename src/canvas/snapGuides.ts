import type { Rect } from '../model/groups.ts'
import { absPositionsOf, absoluteOf, boundsOf, isGroup, storedOf } from '../model/groups.ts'
import type { Model } from '../model/types.ts'

export type SnapGuide = {
  axis: 'x' | 'y'
  /** World coordinate where the guide line sits. */
  at: number
  /** Span of the guide line along the perpendicular axis. */
  from: number
  to: number
}

export type SnapResult = {
  dx: number
  dy: number
  guides: SnapGuide[]
}

const NO_SNAP: SnapResult = { dx: 0, dy: 0, guides: [] }

/** Computes alignment snap guides for dragged React Flow nodes at the given zoom. */
export function snapDraggedNodes(
  model: Model,
  dragged: readonly { id: string; parentId?: string; position: { x: number; y: number } }[],
  zoom: number,
  snapPixels = 6,
): SnapResult {
  const rects: Rect[] = dragged.map((node) => {
    const size = storedOf(model, node.id)
    const origin = node.parentId ? absoluteOf(model, node.parentId) : { x: 0, y: 0 }
    return { x: node.position.x + origin.x, y: node.position.y + origin.y, w: size.w, h: size.h }
  })
  return computeSnapGuides(model, dragged.map((node) => node.id), rects, snapPixels / Math.max(zoom, 0.05))
}

/**
 * Computes draw.io/Excalidraw-style magnetic edge & center alignment guides between the dragged
 * block(s) and stationary blocks on the canvas. Threshold is in world units (caller scales by zoom).
 */
export function computeSnapGuides(
  model: Model,
  draggedIds: readonly string[],
  draggedRects: readonly Rect[],
  threshold: number,
): SnapResult {
  if (draggedIds.length === 0 || draggedRects.length === 0 || threshold <= 0) return NO_SNAP
  const target = boundsOf(draggedRects)
  if (!target) return NO_SNAP

  // Build children map and memoized world coordinates once so dragging stays O(n) on large diagrams.
  const childrenByParent = new Map<string, string[]>()
  for (const node of model.nodes) {
    if (!node.parent) continue
    const list = childrenByParent.get(node.parent)
    if (list) list.push(node.id)
    else childrenByParent.set(node.parent, [node.id])
  }
  const excluded = new Set(draggedIds)
  const queue = [...draggedIds]
  while (queue.length > 0) {
    const id = queue.pop()!
    const kids = childrenByParent.get(id)
    if (!kids) continue
    for (const kid of kids) {
      if (excluded.has(kid)) continue
      excluded.add(kid)
      queue.push(kid)
    }
  }

  const positions = absPositionsOf(model, model.layout)
  const candidates: Rect[] = []
  for (const node of model.nodes) {
    if (excluded.has(node.id) || isGroup(node)) continue
    const pos = positions.get(node.id) ?? { x: 0, y: 0 }
    const box = model.layout[node.id]
    candidates.push({ x: pos.x, y: pos.y, w: box?.w ?? 0, h: box?.h ?? 0 })
  }
  if (candidates.length === 0) return NO_SNAP

  const targetXs = [target.x, target.x + target.w / 2, target.x + target.w]
  const targetYs = [target.y, target.y + target.h / 2, target.y + target.h]

  let bestX: { dist: number; dx: number; at: number; from: number; to: number } | null = null
  let bestY: { dist: number; dy: number; at: number; from: number; to: number } | null = null

  for (const rect of candidates) {
    const refXs = [rect.x, rect.x + rect.w / 2, rect.x + rect.w]
    const refYs = [rect.y, rect.y + rect.h / 2, rect.y + rect.h]

    for (const tx of targetXs) {
      for (const rx of refXs) {
        const dx = rx - tx
        const dist = Math.abs(dx)
        if (dist <= threshold && (!bestX || dist < bestX.dist)) {
          bestX = {
            dist,
            dx,
            at: rx,
            from: Math.min(target.y, rect.y),
            to: Math.max(target.y + target.h, rect.y + rect.h),
          }
        }
      }
    }

    for (const ty of targetYs) {
      for (const ry of refYs) {
        const dy = ry - ty
        const dist = Math.abs(dy)
        if (dist <= threshold && (!bestY || dist < bestY.dist)) {
          bestY = {
            dist,
            dy,
            at: ry,
            from: Math.min(target.x, rect.x),
            to: Math.max(target.x + target.w, rect.x + rect.w),
          }
        }
      }
    }
  }

  const guides: SnapGuide[] = []
  if (bestX) guides.push({ axis: 'x', at: bestX.at, from: bestX.from, to: bestX.to })
  if (bestY) guides.push({ axis: 'y', at: bestY.at, from: bestY.from, to: bestY.to })

  return {
    dx: bestX ? bestX.dx : 0,
    dy: bestY ? bestY.dy : 0,
    guides,
  }
}
