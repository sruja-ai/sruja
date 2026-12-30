import { GROUP_NAME_REACH, PADDING, absoluteOf, boundsOf, isGroup, rectOf, storedOf } from './groups.ts'
import type { Layout, Model } from './types.ts'

/**
 * Resizes and repositions a group tightly around its direct children while keeping every child at its
 * exact world position on the canvas. Does nothing for empty groups or non-groups.
 */
export function fitGroupToContents(model: Model, id: string): Model {
  const group = model.nodes.find((node) => node.id === id)
  if (!group || !isGroup(group)) return model
  const children = model.nodes.filter((node) => node.parent === id)
  if (children.length === 0) return model
  const bounds = boundsOf(children.map((child) => rectOf(model, child.id)))
  if (!bounds) return model

  const parentOrigin = group.parent === undefined ? { x: 0, y: 0 } : absoluteOf(model, group.parent)
  const nextAbsX = bounds.x - PADDING
  const nextAbsY = bounds.y - Math.max(PADDING, GROUP_NAME_REACH + 12)
  const nextLayout: Record<string, Layout> = {
    ...model.layout,
    [id]: {
      x: Math.round(nextAbsX - parentOrigin.x),
      y: Math.round(nextAbsY - parentOrigin.y),
      w: Math.round(bounds.w + 2 * PADDING),
      h: Math.round(bounds.y + bounds.h + PADDING - nextAbsY),
    },
  }
  for (const child of children) {
    const abs = absoluteOf(model, child.id)
    const size = storedOf(model, child.id)
    nextLayout[child.id] = {
      x: Math.round(abs.x - nextAbsX),
      y: Math.round(abs.y - nextAbsY),
      w: size.w,
      h: size.h,
    }
  }
  return { ...model, layout: nextLayout }
}
