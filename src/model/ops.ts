import { propertiesOf } from './connections.ts'
import { freshConnectionProps } from './connectionDefaults.ts'
import type { PackManifest } from '../packs/types.ts'
import { typeLabel } from '../packs/resolve.ts'
import { startSizeOf } from './blockText.ts'
import { forget } from './flows.ts'
import { absoluteOf, addGroup, canJoin, descendants, dropNode, isGroup, storedOf } from './groups.ts'
import { forgetLinkedSystems } from './linkedSystems.ts'
import { isNote } from './notes.ts'
import type { DiagramLevel } from './levels.ts'
import { CUSTOM_BLOCK_LIMIT, coreRef, freshBlockProps, idPrefix, nextId, targetOf, uniqueName } from './defaults.ts'
import type { PaletteEntry } from '../packs/types.ts'
import { cleanAbout } from './about.ts'
import { blockShapeValue, setBlockShape } from './blockShapes.ts'
import { cleanBlockSources } from './blockSources.ts'
import { cleanEdgeLayoutEntry, reverseEdgeLayout, translateSharedEdgeLayouts } from './edgeLayout.ts'
import { evidenceAfterChange } from './evidence.ts'
import type { BlockAbout, Comment, EdgeAnchor, EdgeLayout, JsonValue, LineStyle, Model, ModelEdge, ModelNode, PackRef, Props } from './types.ts'

// The block changes live in their own file to keep this one to the connections and the drawing as a whole.
export { updateBlock, updateBlocks } from './blockOps.ts'
export type { BlockPatch } from './blockOps.ts'

export type Point = { x: number; y: number }

/**
 * Every change to the diagram is one of these pure functions: it takes the model, returns the
 * next model, and leaves the one it was given untouched. That is what makes undo a matter of
 * keeping the earlier models around.
 */

/** How far a block is nudged when it is dropped exactly on top of another one. */
const NUDGE = 28

/**
 * Adds a block of a type with the default properties, at a point on the canvas. It is as wide as
 * its name and the line under it need, and it lands inside the group its middle is in, like a
 * block dropped there by hand. A group starts empty.
 */
export function addBlock(model: Model, type: string, at: Point, packs: readonly PackManifest[], name?: string): Model {
  if (type === 'group') return addGroup(model, at, { name })

  const node: ModelNode = {
    id: nextId(model, idPrefix(packs, type)),
    type,
    // A confirmed name belongs to the initial edit, including its size and any incoming connection.
    name: name ?? (isNote({ type }) ? '' : uniqueName(model, typeLabel(packs, type))),
    props: freshBlockProps(packs, type),
  }
  const added = { ...model, nodes: [...model.nodes, node], layout: { ...model.layout, [node.id]: { x: 0, y: 0, ...startSizeOf(model, packs, type, node.name) } } }
  return dropNode(added, node.id, freeSpot(model, at))
}

function freeSpot(model: Model, at: Point): Point {
  const taken = new Set(model.nodes.map((node) => absoluteOf(model, node.id)).map((spot) => `${spot.x},${spot.y}`))
  const spot = { ...at }
  while (taken.has(`${spot.x},${spot.y}`)) {
    spot.x += NUDGE
    spot.y += NUDGE
  }
  return spot
}

/**
 * Adds a connection from one block to another with the default properties. When one just like it
 * is already there, the diagram is handed back as it was: joining two blocks twice over, by
 * accident, adds nothing. A second connection between the same two blocks is had by changing
 * what the first one carries, and then joining them again. Nothing that cannot be joined, such
 * as a note, is joined, whatever asks for it.
 *
 * Where the active packs say what usually comes after the block at the tail, and what that line
 * does, the new connection says it from the first: a line from a service to a queue sends, and
 * one from a queue to a service is taken.
 */
export function addConnection(model: Model, from: string, to: string, packs: readonly PackManifest[], initialLayout?: EdgeLayout): Model {
  if (!canJoin(model, from, to)) return model
  const tail = model.nodes.find((node) => node.id === from)
  const head = model.nodes.find((node) => node.id === to)
  const props = freshConnectionProps(packs, tail?.type, head?.type)
  const already = model.edges.some((edge) => edge.from === from && edge.to === to && edge.line === undefined && edge.label === undefined && carriesOnly(edge.props, props))
  if (already) return model
  const edge: ModelEdge = { id: nextId(model, 'e'), from, to, props }
  const added: Model = { ...model, edges: [...model.edges, edge] }
  return initialLayout ? setEdgeLayout(added, edge.id, initialLayout) : added
}

/** Whether properties hold exactly what is given, key for key, and nothing else. */
function carriesOnly(props: Props, expected: Props): boolean {
  // Until retry counts became optional, every new connection stored zero. Treat it as
  // a duplicate for this gesture only. Keep the recorded zero intact everywhere else.
  if (props.retries === 0 && expected.retries === undefined) expected = { ...expected, retries: 0 }
  return Object.keys(props).length === Object.keys(expected).length && Object.entries(expected).every(([key, value]) => JSON.stringify(props[key]) === JSON.stringify(value))
}

/** Merges new properties into each connection named, and takes away the ones in `removeProps`. */
export function updateConnections(model: Model, ids: readonly string[], props: Props, removeProps: readonly string[] = []): Model {
  const chosen = new Set(ids)
  return {
    ...model,
    edges: model.edges.map((edge) => {
      if (!chosen.has(edge.id)) return edge
      const nextProps = propertiesOf(edge.props, props, removeProps)
      // What really changed, after the connection's own derivation: changing `interaction` also rewrites `call`.
      const changed = [...new Set([...Object.keys(edge.props), ...Object.keys(nextProps)])].filter(
        (key) => !removeProps.includes(key) && JSON.stringify(edge.props[key]) !== JSON.stringify(nextProps[key]),
      )
      const next: ModelEdge = { ...edge, props: nextProps }
      // An unspecified interaction also removes the derived call property and its evidence.
      const removed = 'call' in edge.props && !('call' in nextProps) ? [...removeProps, 'call'] : removeProps
      const evidence = evidenceAfterChange(edge.evidence, changed, removed)
      if (evidence === undefined) delete next.evidence
      else next.evidence = evidence
      return next
    }),
  }
}

/** Merges new properties into one connection, and takes away the ones in `removeProps`. */
export function updateConnection(model: Model, id: string, props: Props, removeProps: readonly string[] = []): Model {
  return updateConnections(model, [id], props, removeProps)
}

/**
 * What can be changed on a connection: which blocks it joins, how it is drawn, and its properties.
 * `line` and `label` set to null go back to having nothing stored for them.
 */
export type EdgePatch = { from?: string; to?: string; line?: LineStyle | null; label?: string | null; props?: Props; removeProps?: readonly string[] }

/** Changes a connection. Its ends are only moved to two different things that can be joined, as a block can. */
export function updateEdge(model: Model, id: string, patch: EdgePatch): Model {
  const edge = model.edges.find((candidate) => candidate.id === id)
  if (!edge) return model

  const ends = { from: patch.from ?? edge.from, to: patch.to ?? edge.to }
  const next = restyled(edge, patch)
  if (canJoin(model, ends.from, ends.to)) Object.assign(next, ends)
  const retries = next.evidence?.retries
  if (retries?.certainty === 'verified' && (next.from !== edge.from || next.to !== edge.to)) {
    const { confirmedBy: _by, confirmedAt: _at, confirmed: _confirmed, ...rest } = retries
    next.evidence = { ...next.evidence, retries: { ...rest, certainty: 'assumed' } }
  }

  if (JSON.stringify(next) === JSON.stringify(edge)) return model
  const updated: Model = { ...model, edges: model.edges.map((candidate) => (candidate === edge ? next : candidate)) }
  const currentLayout = model.edgeLayout?.[id]
  if (!currentLayout) return updated
  const fromChanged = next.from !== edge.from
  const toChanged = next.to !== edge.to
  if (!fromChanged && !toChanged) return updated
  // Reversing an edge swaps its anchors and reverses its waypoints so the drawn path stays put.
  if (next.from === edge.to && next.to === edge.from) return setEdgeLayout(updated, id, reverseEdgeLayout(currentLayout))
  // Moving one endpoint keeps the untouched endpoint's anchor and clears the moved end + waypoints.
  const preserved: EdgeLayout = {}
  if (!fromChanged && currentLayout.from) preserved.from = currentLayout.from
  if (!toChanged && currentLayout.to) preserved.to = currentLayout.to
  return setEdgeLayout(updated, id, preserved)
}

/**
 * Sets or clears manual routing (anchor sides and/or waypoints) for one connection.
 * Leaves `model.edgeLayout` omitted when every connection is auto-routed.
 */
export function setEdgeLayout(model: Model, id: string, entry: EdgeLayout | null): Model {
  const exists = model.edges.some((edge) => edge.id === id)
  const current = model.edgeLayout?.[id]
  const clean = exists ? cleanEdgeLayoutEntry(entry) : null
  if (JSON.stringify(current ?? null) === JSON.stringify(clean)) return model
  const nextLayout = { ...model.edgeLayout }
  if (clean) nextLayout[id] = clean
  else delete nextLayout[id]
  if (Object.keys(nextLayout).length === 0) {
    const { edgeLayout: _gone, ...rest } = model
    return rest
  }
  return { ...model, edgeLayout: nextLayout }
}

/**
 * Reconnects an edge to new endpoints and/or anchors in a single step.
 * Routes endpoint changes through `updateEdge` so retry evidence invalidation always applies,
 * preserves untouched anchors and distinguishes omitted (`undefined`) from explicit `null`.
 */
export function reconnectEdge(
  model: Model,
  id: string,
  target: { from: string; to: string; fromAnchor?: EdgeAnchor | null; toAnchor?: EdgeAnchor | null },
): Model {
  const edge = model.edges.find((candidate) => candidate.id === id)
  if (!edge || !canJoin(model, target.from, target.to)) return model
  const base = updateEdge(model, id, { from: target.from, to: target.to })
  const current = base.edgeLayout?.[id]
  const nextEntry: EdgeLayout = {
    ...(current?.waypoints ? { waypoints: current.waypoints } : {}),
    ...(current?.labelAt !== undefined ? { labelAt: current.labelAt } : {}),
  }
  const fromAnchor = target.fromAnchor === undefined ? current?.from : (target.fromAnchor ?? undefined)
  const toAnchor = target.toAnchor === undefined ? current?.to : (target.toAnchor ?? undefined)
  if (fromAnchor) nextEntry.from = fromAnchor
  if (toAnchor) nextEntry.to = toAnchor
  return setEdgeLayout(base, id, nextEntry)
}

function restyled(edge: ModelEdge, patch: EdgePatch): ModelEdge {
  const next = { ...edge }
  if (patch.props || patch.removeProps) {
    const removed = patch.removeProps ?? []
    const nextProps = propertiesOf(edge.props, patch.props ?? {}, removed)
    const changed = [...new Set([...Object.keys(edge.props), ...Object.keys(nextProps)])].filter(
      (key) => !removed.includes(key) && JSON.stringify(edge.props[key]) !== JSON.stringify(nextProps[key]),
    )
    next.props = nextProps
    const evidence = evidenceAfterChange(edge.evidence, changed, removed)
    if (evidence === undefined) delete next.evidence
    else next.evidence = evidence
  }
  // The usual way of drawing, and no label, are left out of the file rather than written down.
  if (patch.line) next.line = patch.line
  else if (patch.line === null) delete next.line
  const label = patch.label?.trim()
  if (label) next.label = label
  else if (patch.label !== undefined) delete next.label
  return next
}

export type Move = { id: string; x: number; y: number }

/** Moves blocks to new positions, keeping their sizes. Translates waypoints when both ends share the same world-coordinate shift. */
export function moveBlocks(model: Model, moves: readonly Move[]): Model {
  const layout = { ...model.layout }
  const movedSet = new Set(moves.map((move) => move.id))
  let beforeAbs: Map<string, Point> | null = null
  let nodeById: Map<string, ModelNode> | null = null

  if (model.edgeLayout) {
    // Build parent->children and id->node maps once so moving a large group is strictly O(n).
    nodeById = new Map<string, ModelNode>()
    const childrenByParent = new Map<string, string[]>()
    for (const node of model.nodes) {
      nodeById.set(node.id, node)
      if (!node.parent) continue
      const list = childrenByParent.get(node.parent)
      if (list) list.push(node.id)
      else childrenByParent.set(node.parent, [node.id])
    }
    const allMoved = new Set<string>(movedSet)
    const queue = [...movedSet]
    while (queue.length > 0) {
      const current = queue.pop()!
      const kids = childrenByParent.get(current)
      if (!kids) continue
      for (const kid of kids) {
        if (allMoved.has(kid)) continue
        allMoved.add(kid)
        queue.push(kid)
      }
    }
    beforeAbs = new Map<string, Point>()
    for (const id of allMoved) beforeAbs.set(id, absInLayout(nodeById, model.layout, id))
  }

  for (const { id, x, y } of moves) {
    const { w, h } = storedOf(model, id)
    layout[id] = { x, y, w, h }
  }
  const moved: Model = { ...model, layout }
  if (!model.edgeLayout || !beforeAbs || !nodeById || beforeAbs.size === 0) return moved
  const deltas = new Map<string, { dx: number; dy: number }>()
  for (const [id, prev] of beforeAbs) {
    const next = absInLayout(nodeById, layout, id)
    deltas.set(id, { dx: next.x - prev.x, dy: next.y - prev.y })
  }
  return translateSharedEdgeLayouts(moved, deltas)
}

function absInLayout(nodeById: ReadonlyMap<string, ModelNode>, layout: Model['layout'], id: string): Point {
  let x = 0
  let y = 0
  let current: string | undefined = id
  const seen = new Set<string>()
  while (current !== undefined && !seen.has(current)) {
    seen.add(current)
    const pos = layout[current]
    if (pos) {
      x += pos.x
      y += pos.y
    }
    current = nodeById.get(current)?.parent
  }
  return { x, y }
}

export type Size = { w: number; h: number }

/** Resizes a block, keeping its position. */
export function resizeBlock(model: Model, id: string, size: Size): Model {
  const position = storedOf(model, id)
  return { ...model, layout: { ...model.layout, [id]: { ...position, ...size } } }
}

/**
 * Removes blocks and connections. A removed block takes its position and every connection
 * touching it, and the questions dismissed for anything removed go with it. What was inside a
 * removed group is not removed with it unless it is named too: it goes up to the nearest group
 * that stays. `removeGroup` is for asking for the whole group, contents and all.
 */
export function removeElements(model: Model, nodeIds: readonly string[], edgeIds: readonly string[]): Model {
  const removedNodes = new Set(nodeIds)
  const removedEdges = new Set(edgeIds)
  const stays = (edge: ModelEdge) => !removedEdges.has(edge.id) && !removedNodes.has(edge.from) && !removedNodes.has(edge.to)
  const removed = new Set([...removedNodes, ...model.edges.filter((edge) => !stays(edge)).map((edge) => edge.id)])
  const kept = releasedBy(model, removedNodes)
  const gone = model.edges.filter((edge) => !stays(edge)).map((edge) => edge.id)

  const prunedEdgeLayout = model.edgeLayout
    ? Object.fromEntries(Object.entries(model.edgeLayout).filter(([id]) => !removed.has(id)))
    : undefined
  const withEdgeLayout: Model = {
    ...forgetLinkedSystems(model, removedNodes),
    nodes: kept.nodes.filter((node) => !removedNodes.has(node.id)),
    edges: model.edges.filter(stays),
    layout: Object.fromEntries(Object.entries(kept.layout).filter(([id]) => !removedNodes.has(id))),
    dismissed: model.dismissed.filter((key) => !removed.has(targetOf(key))),
  }
  if (prunedEdgeLayout && Object.keys(prunedEdgeLayout).length > 0) withEdgeLayout.edgeLayout = prunedEdgeLayout
  else delete withEdgeLayout.edgeLayout

  return forget(withEdgeLayout, nodeIds, gone)
}

/** The diagram with every block whose group is being removed moved up to the nearest group that stays, each keeping its place on the canvas. */
function releasedBy(model: Model, removed: Set<string>): Pick<Model, 'nodes' | 'layout'> {
  const nodes = [...model.nodes]
  const layout = { ...model.layout }
  let changed = false

  model.nodes.forEach((node, index) => {
    if (removed.has(node.id) || node.parent === undefined || !removed.has(node.parent)) return
    let above: string | undefined = node.parent
    while (above !== undefined && removed.has(above)) above = model.nodes.find((candidate) => candidate.id === above)?.parent
    const from = absoluteOf(model, node.parent)
    const to = above === undefined ? { x: 0, y: 0 } : absoluteOf(model, above)
    const { x, y, w, h } = storedOf(model, node.id)

    const moved: ModelNode = { ...node }
    if (above === undefined) delete moved.parent
    else moved.parent = above
    nodes[index] = moved
    layout[node.id] = { x: from.x + x - to.x, y: from.y + y - to.y, w, h }
    changed = true
  })

  return changed ? { nodes, layout } : model
}

/**
 * Removes a group. With `keepContents`, what is inside it goes up to the level the group was at,
 * each block keeping its place on the canvas. Without, everything inside it goes with it.
 */
export function removeGroup(model: Model, id: string, keepContents: boolean): Model {
  const group = model.nodes.find((node) => node.id === id)
  if (!group) return model
  if (!isGroup(group) || !keepContents) return removeElements(model, [id, ...descendants(model, id)], [])

  const { x, y } = absoluteOf(model, id)
  const to = group.parent === undefined ? { x: 0, y: 0 } : absoluteOf(model, group.parent)
  const layout = { ...model.layout }
  const nodes = model.nodes.map((node) => {
    if (node.parent !== id) return node
    const saved = storedOf(model, node.id)
    layout[node.id] = { x: x + saved.x - to.x, y: y + saved.y - to.y, w: saved.w, h: saved.h }
    // An undefined parent would be written into the file, so it is taken away instead.
    const { parent: _was, ...rest } = node
    return group.parent === undefined ? rest : { ...rest, parent: group.parent }
  })
  return removeElements({ ...model, nodes, layout }, [id], [])
}

/** Opens the groups named: what is inside each goes up one level, keeping its place on the canvas. */
export function ungroup(model: Model, ids: readonly string[]): Model {
  let next = model
  // In list order, so a group inside another is opened after the one around it.
  for (const node of model.nodes) {
    if (ids.includes(node.id) && isGroup(node)) next = removeGroup(next, node.id, true)
  }
  return next
}

/**
 * Switches a pack on for this diagram or off. Core is always on, so it is always first in the list.
 */
export function setPackActive(model: Model, pack: PackRef | string, active: boolean): Model {
  const { id, version } = typeof pack === 'string' ? { id: pack, version: undefined } : pack
  if (id === 'core') return model
  const others = model.packs.filter((ref) => ref.id !== 'core' && ref.id !== id)
  // Switched on without saying which version: the version already listed, if there is one, stands.
  const kept = model.packs.find((ref) => ref.id === id)
  const switchedOn: PackRef = version !== undefined ? { id, version } : kept ?? { id }

  return { ...model, packs: active ? [coreRef(model), ...others, switchedOn] : [coreRef(model), ...others] }
}

/** A block type the drawing defines (spec 10). One that would share another's id is not added, and the
    sheet says so. */
export function defineBlockType(model: Model, entry: PaletteEntry, shape?: JsonValue): { model: Model; warnings: string[] } {
  const defined = model.blocks ?? []
  if (defined.some((one) => one.type === entry.type)) {
    return { model, warnings: [`A block type called ${entry.type} is already defined, so the new one is not added.`] }
  }
  if (defined.length >= CUSTOM_BLOCK_LIMIT) {
    return { model, warnings: [`This diagram has ${defined.length} custom block types. One can be added only when there are fewer than ${CUSTOM_BLOCK_LIMIT}, so remove ${defined.length - CUSTOM_BLOCK_LIMIT + 1} first.`] }
  }
  return { model: setBlockShape({ ...model, blocks: [...defined, entry] }, entry.type, shape), warnings: [] }
}

/** Changes a block type the drawing defines: the entry with the same id is replaced where it stood,
    so the blocks drawn with it keep their type and take the new name, icon, colour and fields. The
    same model when nothing changed or no type of that id is defined. */
export function redefineBlockType(model: Model, entry: PaletteEntry, shape = blockShapeValue(model.blockShapes, entry.type)): Model {
  const defined = model.blocks ?? []
  const current = defined.find((one) => one.type === entry.type)
  if (current === undefined) return model
  const changed = JSON.stringify(current) !== JSON.stringify(entry)
  const next = changed ? { ...model, blocks: defined.map((one) => one.type === entry.type ? entry : one) } : model
  return setBlockShape(next, entry.type, shape)
}

/** A block type taken away: its blocks become plain blocks of the kind they extended, keeping their
    names, connections and properties, or go with it. */
export function removeBlockType(model: Model, type: string, withBlocks: 'plain' | 'blocks'): Model {
  const defined = (model.blocks ?? []).filter((one) => one.type !== type)
  const kind = model.blocks?.find((one) => one.type === type)?.extends
  if (kind === undefined) return model
  const withoutType = setBlockShape({ ...model, blocks: defined }, type, undefined)
  if (defined.length === 0) delete withoutType.blocks
  // The source goes with the type, so one defined again under this id is not taken for the library's.
  const sources = cleanBlockSources(model.blockSources, defined)
  if (sources) withoutType.blockSources = sources
  else delete withoutType.blockSources
  if (withBlocks === 'plain') {
    return { ...withoutType, nodes: withoutType.nodes.map((node) => (node.type === type ? { ...node, type: kind } : node)) }
  }
  const doomed = withoutType.nodes.filter((node) => node.type === type).map((node) => node.id)
  return removeElements(withoutType, doomed, [])
}

/** A comment pinned to a block, a connection or a question, with who wrote it and when. One undo step for
    adding it, one for changing it, one for taking it away — the store sees to that. */
export function addComment(model: Model, target: string, author: string, text: string, at = new Date().toISOString()): Model {
  const comment: Comment = { id: nextId(model, 'c'), target, author, at, text }
  return { ...model, comments: [...(model.comments ?? []), comment] }
}

/** Only the words change: who wrote a comment and when it was written are what they were. */
export function updateComment(model: Model, id: string, text: string): Model {
  if (!(model.comments ?? []).some((comment) => comment.id === id)) return model
  return { ...model, comments: (model.comments ?? []).map((comment) => (comment.id === id ? { ...comment, text } : comment)) }
}

/** A comment taken away is gone from the file. One whose target is gone, though, stays, until it is taken away by hand.
    With the last one gone, the file says nothing of comments at all. */
export function removeComment(model: Model, id: string): Model {
  const kept = (model.comments ?? []).filter((comment) => comment.id !== id)
  if (kept.length === (model.comments ?? []).length) return model
  const { comments: _gone, ...rest } = model
  return kept.length > 0 ? { ...rest, comments: kept } : rest
}

/** Why a question was put aside, by the question's key. One question has one reason. An empty reason is taken
    away, so the file carries only what was said. The note stays when the question is brought back, so putting it
    aside again does not ask for the same reason twice. */
export function setDismissalNote(model: Model, key: string, note: string): Model {
  const notes = { ...(model.dismissalNotes ?? {}) }
  if (note.trim() === '') delete notes[key]
  else notes[key] = note
  return { ...model, dismissalNotes: notes }
}

/** The level the diagram is drawn at, from C4 (spec 12). None of them: the key is taken out of the file altogether. */
export function setLevel(model: Model, level: DiagramLevel | undefined): Model {
  if (level === undefined) {
    if (model.level === undefined) return model
    const { level: _gone, ...rest } = model
    return rest
  }
  return model.level === level ? model : { ...model, level }
}

/** Puts one question aside or brings it back — the dismissal of one finding, by its "ruleId:targetId" key.
    Several keys, as for a question asked of several blocks, are one change. */
export function setDismissed(model: Model, key: string | readonly string[], dismissed: boolean): Model {
  const kept = new Set(model.dismissed)
  const changing = (typeof key === 'string' ? [key] : key).filter((one) => kept.has(one) !== dismissed)
  if (changing.length === 0) return model
  return { ...model, dismissed: dismissed ? [...model.dismissed, ...changing] : model.dismissed.filter((one) => !changing.includes(one)) }
}

/** Sets one of the diagram's own About defaults (roadmap #166). A field emptied is taken away, and with
    the last one the whole key leaves the file. What the blocks inherit is read from it, never copied. */
export function setDiagramAbout(model: Model, patch: Partial<BlockAbout>): Model {
  const cleaned = cleanAbout({ ...model.about, ...patch })
  const next = { ...model }
  if (cleaned) next.about = cleaned
  else delete next.about
  return next
}
