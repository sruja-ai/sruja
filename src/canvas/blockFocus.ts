import { isGroup } from '../model/groups.ts'
import { isNote } from '../model/notes.ts'
import type { Model } from '../model/types.ts'
import { useUi } from '../state/ui.ts'
import { focusBlock } from './focusedItem.ts'

/** What single-block focus picks out around one block, and what lies outside it. */
export type BlockFocus = {
  neighbourNodes: ReadonlySet<string>
  neighbourEdges: ReadonlySet<string>
  outsideNodes: ReadonlySet<string>
  outsideEdges: ReadonlySet<string>
}

/** Returns the direct connections and neighbours of a block, or null for a note, a missing block or a group without connections. */
export function blockFocusOf(model: Model, blockId: string): BlockFocus | null {
  const target = model.nodes.find((node) => node.id === blockId)
  if (!target || isNote(target)) return null
  const touching = model.edges.filter((edge) => edge.from === blockId || edge.to === blockId)
  // Regular groups contain children rather than edges; only focus a group that carries direct connections.
  if (isGroup(target) && touching.length === 0) return null
  const neighbourEdges = new Set(touching.map((edge) => edge.id))
  const neighbourNodes = new Set(touching.flatMap((edge) => [edge.from, edge.to]).filter((id) => id !== blockId))
  return {
    neighbourNodes,
    neighbourEdges,
    outsideNodes: new Set(model.nodes.filter((node) => node.id !== blockId && !neighbourNodes.has(node.id)).map((node) => node.id)),
    outsideEdges: new Set(model.edges.filter((edge) => !neighbourEdges.has(edge.id)).map((edge) => edge.id)),
  }
}

/**
 * Returns whether single-block focus fades the rest of the diagram. It does while the diagram is only being read, or is
 * zoomed out too far to follow its lines. At working zoom a click is usually the start of an edit, so only the
 * connections are accented.
 */
export function fadesOutsideBlockFocus({ viewOnly, zoomedOut }: { viewOnly: boolean; zoomedOut: boolean }): boolean {
  return viewOnly || zoomedOut
}

/** Ends single-block focus and keeps the keyboard on the block, since the control that was pressed goes away with it. */
export function clearBlockFocus(blockId: string): void {
  useUi.getState().select({})
  focusBlock(blockId)
}
