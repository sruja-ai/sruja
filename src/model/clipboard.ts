import { cleanBlockShapes } from './blockShapes.ts'
import type { BlockShapes } from './blockShapes.ts'
import { CUSTOM_BLOCK_LIMIT, DEFAULT_SIZE, freshId, idPrefix, takenIds } from './defaults.ts'
import { absoluteOf, boundsOf, descendants } from './groups.ts'
import { cleanEdgeLayout, translateEdgeWaypoints } from './edgeLayout.ts'
import { linkedSystemEntries, linkedSystemsAmong, withLinkedSystems } from './linkedSystems.ts'
import type { EdgeLayout, Layout, LinkedSystem, Model, ModelEdge, ModelNode } from './types.ts'
import type { PackManifest, PaletteEntry } from '../packs/types.ts'
import type { Point } from './ops.ts'

/*
 * Copying and pasting, as pure functions over the diagram. What was copied is a plain object,
 * so it can be written to the system clipboard as text and read back in another tab.
 */

/** How far a pasted set is moved from where it was copied, so the two can be told apart. */
const OFFSET = 20

export type Clipboard = {
  nodes: ModelNode[]
  edges: ModelEdge[]
  layout: Record<string, Layout>
  /** Manual routing for copied connections, keyed by the copied edge id. */
  edgeLayout?: Record<string, EdgeLayout>
  /** The custom types of the copied blocks, so a paste into another diagram can bring them along. */
  blocks?: PaletteEntry[]
  blockShapes?: BlockShapes
  /** The published systems the copied blocks stand for, by the ids they had. */
  linkedSystems?: LinkedSystem[]
  /** The same as clipboard text has them. `checkedClipboard` checks them before they are used. */
  uncheckedTypes?: { blocks: unknown[]; blockShapes: unknown }
}

export type Pasted = { model: Model; nodeIds: string[]; edgeIds: string[] }

/**
 * What was copied: the blocks named, with every connection between them and where each one sits.
 * A group brings everything inside it. A block inside a group that is copied without it goes to
 * the top level, where it already was on the canvas.
 */
export function copyOf(model: Model, nodeIds: readonly string[]): Clipboard {
  const wanted = new Set(nodeIds)
  for (const id of nodeIds) for (const child of descendants(model, id)) wanted.add(child)

  const nodes = model.nodes
    .filter((node) => wanted.has(node.id))
    .map((node) => {
      const copy = structuredClone(node)
      if (copy.parent !== undefined && !wanted.has(copy.parent)) delete copy.parent
      return copy
    })
  const ids = new Set(nodes.map((node) => node.id))
  const edges = model.edges.filter((edge) => ids.has(edge.from) && ids.has(edge.to)).map((edge) => structuredClone(edge))

  const layout: Record<string, Layout> = {}
  for (const copy of nodes) {
    const original = model.nodes.find((node) => node.id === copy.id)
    const saved = model.layout[copy.id] ?? { x: 0, y: 0, ...DEFAULT_SIZE }
    // A block leaving its group keeps its place on the canvas: its own position plus the group's.
    const group = original?.parent !== undefined && !wanted.has(original.parent) ? absoluteOf(model, original.parent) : undefined
    layout[copy.id] = group ? { ...saved, x: saved.x + group.x, y: saved.y + group.y } : saved
  }

  const blocks = typesForNodes(model.blocks ?? [], nodes)
  const blockShapes = cleanBlockShapes(model.blockShapes, blocks)
  const linkedSystems = linkedSystemsAmong(model, ids)
  const edgeLayout = cleanEdgeLayout(model.edgeLayout, new Set(edges.map((edge) => edge.id)))
  return {
    nodes,
    edges,
    layout,
    ...(edgeLayout && { edgeLayout }),
    ...(linkedSystems.length && { linkedSystems }),
    ...(blocks.length && { blocks }),
    ...(blockShapes && { blockShapes }),
  }
}

/**
 * Puts what was copied back into the diagram with new ids. The set moves a little from where it
 * was, or its top-left corner goes to `at` when a point is given. With `keepIds`, the ids of a cut
 * come back as they were, so what hangs from a block stays hanging from it; the ask is dropped when
 * any id would clash with one already there. The old opens field never comes out of a paste. The
 * model given is left as it was.
 */
export function pasted(clipboard: Clipboard, model: Model, packs: readonly PackManifest[], at?: Point, keepIds = false): Pasted {
  if (clipboard.nodes.length === 0) return { model, nodeIds: [], edgeIds: [] }

  // A cut's ids come back only when nothing in the diagram uses them already. A resource match or policy record
  // that still names the block is waiting for just this block.
  const takenNow = takenIds(model)
  const inUse = keepIds ? takenIds({ ...model, resourceMatches: undefined, policyRecords: undefined }) : takenNow
  const safe = keepIds && !clipboard.nodes.some((node) => inUse.has(node.id))

  // Top-level blocks move as one set. Blocks inside a copied group keep their place relative to it.
  const inside = new Set(clipboard.nodes.map((node) => node.id))
  const atTop = (node: ModelNode) => node.parent === undefined || !inside.has(node.parent)
  const origin = clipboard.nodes.filter(atTop).reduce(
    (corner, node) => {
      const { x, y } = clipboard.layout[node.id] ?? { x: 0, y: 0 }
      return { x: Math.min(corner.x, x), y: Math.min(corner.y, y) }
    },
    { x: Number.POSITIVE_INFINITY, y: Number.POSITIVE_INFINITY },
  )
  const shift = at ? { x: at.x - origin.x, y: at.y - origin.y } : { x: OFFSET, y: OFFSET }

  // The ids that come back are spoken for as well, so a new id never lands on one of them.
  const id = freshId(safe ? new Set([...takenNow, ...clipboard.nodes.map((node) => node.id), ...clipboard.edges.map((edge) => edge.id)]) : takenNow)
  const ids = new Map<string, string>()
  const placed = ordered(clipboard.nodes).map((copy) => {
    // The old opens field has no say any more: a paste never carries a link to another diagram.
    // Its named views are links of the same kind (roadmap #199).
    const { opens: _gone, views: _goneViews, ...withoutOpens } = copy as typeof copy & { opens?: unknown; views?: unknown }
    const next = safe
      ? { ...(structuredClone(withoutOpens) as ModelNode), id: copy.id }
      : { ...(structuredClone(withoutOpens) as ModelNode), id: id(idPrefix(packs, copy.type)) }
    // A group that came along is known by now, because groups come first in the list.
    if (next.parent !== undefined) {
      const group = ids.get(next.parent)
      if (group) next.parent = group
      else delete next.parent
    }
    ids.set(copy.id, next.id)
    return { copy, next }
  })

  const edgeIdsMap = new Map<string, string>()
  const edges = clipboard.edges.flatMap((edge) => {
    const from = ids.get(edge.from)
    const to = ids.get(edge.to)
    // A connection whose end did not come along has nothing to join. A kept set keeps its own edge ids too, except one
    // that a connection drawn since the cut has taken.
    if (!from || !to) return []
    const nextEdgeId = safe && !inUse.has(edge.id) ? edge.id : id('e')
    edgeIdsMap.set(edge.id, nextEdgeId)
    return [{ ...structuredClone(edge), id: nextEdgeId, from, to }]
  })

  const nextEdgeLayout: Record<string, EdgeLayout> = { ...model.edgeLayout }
  if (clipboard.edgeLayout) {
    for (const [oldId, newId] of edgeIdsMap) {
      const shifted = translateEdgeWaypoints(clipboard.edgeLayout[oldId], shift.x, shift.y)
      if (shifted) nextEdgeLayout[newId] = shifted
    }
  }

  const layout = { ...model.layout }
  for (const { copy, next } of placed) {
    const saved = clipboard.layout[copy.id] ?? { x: 0, y: 0, ...DEFAULT_SIZE }
    layout[next.id] = atTop(copy) ? { ...saved, x: saved.x + shift.x, y: saved.y + shift.y } : saved
  }

  const nodes = placed.map(({ next }) => next)
  const added = copiedTypes(clipboard.blocks, nodes, model, packs)
  const shapes = cleanBlockShapes(clipboard.blockShapes, added)
  // The entry a kept id already had goes first, or the block would have two.
  const arriving = linkedSystemsAmong(clipboard, inside).map(({ block, ...rest }) => ({ block: ids.get(block)!, ...rest }))
  const linkedSystems = [...linkedSystemEntries(model).filter((entry) => !arriving.some(({ block }) => block === entry.block)), ...arriving]
  return {
    model: {
      ...withLinkedSystems(model, linkedSystems), nodes: [...model.nodes, ...nodes], edges: [...model.edges, ...edges], layout,
      ...(Object.keys(nextEdgeLayout).length > 0 && { edgeLayout: nextEdgeLayout }),
      ...(added.length && { blocks: [...(model.blocks ?? []), ...added] }),
      ...(shapes && { blockShapes: { ...model.blockShapes, ...shapes } }),
    },
    nodeIds: nodes.map((node) => node.id),
    edgeIds: edges.map((edge) => edge.id),
  }
}

/** Returns the definitions these blocks use, with the custom types those extend. */
function typesForNodes(definitions: readonly PaletteEntry[], nodes: readonly ModelNode[]): PaletteEntry[] {
  const needed = new Set(nodes.map((node) => node.type))
  const byType = new Map(definitions.map((entry) => [entry.type, entry]))
  for (const type of needed) {
    const base = byType.get(type)?.extends
    if (base !== undefined) needed.add(base)
  }
  return definitions.filter((entry) => needed.has(entry.type))
}

/** Returns the definitions to add for pasted blocks. A type the destination already has keeps its meaning there, so neither it nor what the copied one extends is added. */
function copiedTypes(incoming: readonly PaletteEntry[] | undefined, nodes: readonly ModelNode[], model: Model, packs: readonly PackManifest[]): PaletteEntry[] {
  if (!incoming?.length) return []
  const defined = model.blocks ?? []
  const taken = new Set([...model.nodes, ...defined, ...packs.flatMap((pack) => pack.palette ?? [])].map((entry) => entry.type))
  const missing = incoming.filter((entry) => {
    if (taken.has(entry.type)) return false
    taken.add(entry.type)
    return true
  })
  return typesForNodes(missing, nodes).slice(0, Math.max(0, CUSTOM_BLOCK_LIMIT - defined.length))
}

/** Groups first, then what is inside them, so the canvas list can be read from the top down. */
function ordered(nodes: readonly ModelNode[]): ModelNode[] {
  const known = new Set(nodes.map((node) => node.id))
  const depth = (node: ModelNode, seen = new Set<string>()): number => {
    if (node.parent === undefined || !known.has(node.parent) || seen.has(node.parent)) return 0
    const parent = nodes.find((candidate) => candidate.id === node.parent)
    return parent ? 1 + depth(parent, seen.add(node.parent)) : 0
  }
  return nodes.map((node, index) => ({ node, index, depth: depth(node) })).toSorted((a, b) => a.depth - b.depth || a.index - b.index).map(({ node }) => node)
}

/**
 * The corner to give `pasted` so that what was copied lands with its middle at a point, such as
 * the middle of the view.
 */
export function centredOn(clipboard: Clipboard, centre: Point): Point {
  const size = extentOf(clipboard)
  return { x: centre.x - size.w / 2, y: centre.y - size.h / 2 }
}

/** How much of the canvas the copied set covers, measured from the corner `pasted` puts at its top left. */
export function extentOf(clipboard: Clipboard): { w: number; h: number } {
  const inside = new Set(clipboard.nodes.map((node) => node.id))
  const box = boundsOf(
    clipboard.nodes
      .filter((node) => node.parent === undefined || !inside.has(node.parent))
      .map((node) => clipboard.layout[node.id] ?? { x: 0, y: 0, ...DEFAULT_SIZE }),
  )
  return box ? { w: box.w, h: box.h } : { w: 0, h: 0 }
}
