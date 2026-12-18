import { withCall } from './connections.ts'
import { freshConnectionProps } from './connectionDefaults.ts'
import type { PackManifest } from '../packs/types.ts'
import { typeLabel } from '../packs/resolve.ts'
import { startSizeOf } from './blockText.ts'
import { forget } from './flows.ts'
import { absoluteOf, addGroup, canJoin, descendants, dropNode, isGroup, storedOf } from './groups.ts'
import { isNote } from './notes.ts'
import type { DiagramLevel } from './levels.ts'
import { coreRef, defaultProps, idPrefix, nextId, targetOf, uniqueName } from './defaults.ts'
import type { PaletteEntry } from '../packs/types.ts'
import { cleanAbout } from './about.ts'
import type { BlockAbout, Comment, Evidence, EvidenceRecord, LineStyle, Model, ModelEdge, ModelNode, PackRef, Props, StandInRef } from './types.ts'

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
export function addBlock(model: Model, type: string, at: Point, packs: readonly PackManifest[]): Model {
  if (type === 'group') return addGroup(model, at)

  const node: ModelNode = {
    id: nextId(model, idPrefix(packs, type)),
    type,
    // A note starts with nothing in it. Any other block is named after its type, so that no two are called the same.
    name: isNote({ type }) ? '' : uniqueName(model, typeLabel(packs, type)),
    props: defaultProps(packs, type),
  }
  const added = { ...model, nodes: [...model.nodes, node], layout: { ...model.layout, [node.id]: { x: 0, y: 0, ...startSizeOf(model, packs, type) } } }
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
export function addConnection(model: Model, from: string, to: string, packs: readonly PackManifest[]): Model {
  if (!canJoin(model, from, to)) return model
  const tail = model.nodes.find((node) => node.id === from)
  const head = model.nodes.find((node) => node.id === to)
  const props = freshConnectionProps(packs, tail?.type, head?.type)
  const already = model.edges.some((edge) => edge.from === from && edge.to === to && edge.line === undefined && edge.label === undefined && carriesOnly(edge.props, props))
  if (already) return model
  const edge: ModelEdge = { id: nextId(model, 'e'), from, to, props }
  return { ...model, edges: [...model.edges, edge] }
}

/** Whether properties hold exactly what is given, key for key, and nothing else. */
function carriesOnly(props: Props, expected: Props): boolean {
  return Object.keys(props).length === Object.keys(expected).length && Object.entries(expected).every(([key, value]) => JSON.stringify(props[key]) === JSON.stringify(value))
}

/**
 * What can be changed on a block. `props` is merged into the properties already there, and the
 * properties in `removeProps` are taken away, as if they had never been stored.
 */
export type BlockPatch = {
  name?: string
  notes?: string
  props?: Props
  removeProps?: readonly string[]
  locked?: boolean
  opens?: string | null
  standIn?: boolean | StandInRef
  about?: BlockAbout
}

export function updateBlock(model: Model, id: string, patch: BlockPatch): Model {
  return { ...model, nodes: model.nodes.map((node) => (node.id === id ? patched(node, patch) : node)) }
}

function patched(node: ModelNode, patch: BlockPatch): ModelNode {
  const next = { ...node }
  if (patch.name !== undefined) next.name = patch.name
  if (patch.props || patch.removeProps) {
    next.props = without({ ...node.props, ...patch.props }, patch.removeProps ?? [])
    const evidence = withoutConfirmation(node.evidence, [...Object.keys(patch.props ?? {}), ...(patch.removeProps ?? [])])
    if (evidence === undefined) delete next.evidence
    else next.evidence = evidence
  }
  if (patch.notes === '') delete next.notes
  else if (patch.notes !== undefined) next.notes = patch.notes
  // Unlocked is the usual state, so it is left out of the file rather than written as false.
  if (patch.locked === true) next.locked = true
  else if (patch.locked === false) delete next.locked
  // A block that opens no other diagram says nothing about it in the file.
  if (patch.opens) next.opens = patch.opens
  else if (patch.opens === null) delete next.opens
  if (patch.standIn === true) next.standIn = true
  else if (patch.standIn === false) delete next.standIn
  else if (typeof patch.standIn === 'object' && patch.standIn !== null) next.standIn = { ...patch.standIn }
  if (patch.about !== undefined) {
    const cleaned = cleanAbout({ ...node.about, ...patch.about })
    if (cleaned) next.about = cleaned
    else delete next.about
  }
  return next
}

/** Changes the blocks named, and only those. Several change together, so the caller makes one undo step of it. */
export function updateBlocks(model: Model, ids: readonly string[], patch: BlockPatch): Model {
  const chosen = new Set(ids)
  return { ...model, nodes: model.nodes.map((node) => (chosen.has(node.id) ? patched(node, patch) : node)) }
}

/** Merges new properties into each connection named, and takes away the ones in `removeProps`. */
export function updateConnections(model: Model, ids: readonly string[], props: Props, removeProps: readonly string[] = []): Model {
  const chosen = new Set(ids)
  const changed = [...Object.keys(props), ...removeProps]
  return {
    ...model,
    edges: model.edges.map((edge) => {
      if (!chosen.has(edge.id)) return edge
      const next: ModelEdge = { ...edge, props: propertiesOf(edge.props, props, removeProps) }
      const evidence = withoutConfirmation(edge.evidence, changed)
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

function without(props: Props, keys: readonly string[]): Props {
  return Object.fromEntries(Object.entries(props).filter(([key]) => !keys.includes(key)))
}

/**
 * Evidence after a value changed: the entries for the changed keys lose their confirmation, since
 * it was given for the old value, and keep their origin. Returns undefined when nothing is left.
 */
function withoutConfirmation(evidence: EvidenceRecord | undefined, changed: readonly string[]): EvidenceRecord | undefined {
  if (evidence === undefined) return undefined
  const next = Object.fromEntries(
    Object.entries(evidence).map(([key, entry]) => {
      if (!changed.includes(key) || entry.confirmedBy === undefined) return [key, entry]
      const { confirmedBy: _by, confirmedAt: _at, ...rest } = entry
      return [key, rest]
    }),
  )
  return Object.keys(next).length === 0 ? undefined : next
}

/**
 * Confirms the value of one property without changing its origin, so an inferred value stays
 * inferred and is known to have been checked. Returns the model as it was when there is no such
 * evidence to confirm.
 */
export function confirmEvidence(model: Model, targetId: string, key: string, by: string, at: string): Model {
  const confirm = (entry: Evidence): Evidence => ({ ...entry, confirmedBy: by, confirmedAt: at })
  const nodes = model.nodes.map((node) => {
    const entry = node.evidence?.[key]
    return node.id === targetId && entry !== undefined ? { ...node, evidence: { ...node.evidence, [key]: confirm(entry) } } : node
  })
  const edges = model.edges.map((edge) => {
    const entry = edge.evidence?.[key]
    return edge.id === targetId && entry !== undefined ? { ...edge, evidence: { ...edge.evidence, [key]: confirm(entry) } } : edge
  })
  return { ...model, nodes, edges }
}

/**
 * A connection's properties after a change. This is the one place where what a connection does is
 * turned into whether the caller waits, which is written beside it as `call` for a version that
 * reads only that. A change that does not touch what the connection does leaves that alone, as a
 * connection from an older file has it.
 */
function propertiesOf(stored: Props, props: Props, removeProps: readonly string[]): Props {
  const next = without({ ...stored, ...props }, removeProps)
  return 'interaction' in props || removeProps.includes('interaction') ? withCall(next) : next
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

  if (JSON.stringify(next) === JSON.stringify(edge)) return model
  return { ...model, edges: model.edges.map((candidate) => (candidate === edge ? next : candidate)) }
}

function restyled(edge: ModelEdge, patch: EdgePatch): ModelEdge {
  const next = { ...edge }
  if (patch.props || patch.removeProps) next.props = propertiesOf(edge.props, patch.props ?? {}, patch.removeProps ?? [])
  // The usual way of drawing, and no label, are left out of the file rather than written down.
  if (patch.line) next.line = patch.line
  else if (patch.line === null) delete next.line
  const label = patch.label?.trim()
  if (label) next.label = label
  else if (patch.label !== undefined) delete next.label
  return next
}

export type Move = { id: string; x: number; y: number }

/** Moves blocks to new positions, keeping their sizes. */
export function moveBlocks(model: Model, moves: readonly Move[]): Model {
  const layout = { ...model.layout }
  for (const { id, x, y } of moves) {
    const { w, h } = storedOf(model, id)
    layout[id] = { x, y, w, h }
  }
  return { ...model, layout }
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

  return forget(
    {
      ...model,
      nodes: kept.nodes.filter((node) => !removedNodes.has(node.id)),
      edges: model.edges.filter(stays),
      layout: Object.fromEntries(Object.entries(kept.layout).filter(([id]) => !removedNodes.has(id))),
      dismissed: model.dismissed.filter((key) => !removed.has(targetOf(key))),
    },
    nodeIds,
    gone,
  )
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
export function defineBlockType(model: Model, entry: PaletteEntry): { model: Model; warnings: string[] } {
  const defined = model.blocks ?? []
  if (defined.some((one) => one.type === entry.type)) {
    return { model, warnings: [`A block type called ${entry.type} is already defined, so the new one is not added.`] }
  }
  return { model: { ...model, blocks: [...defined, entry] }, warnings: [] }
}

/** A block type taken away: its blocks become plain blocks of the kind they extended, keeping their
    names, connections and properties, or go with it. At most twenty can be defined, so the type is
    never in the file twice. */
export function removeBlockType(model: Model, type: string, withBlocks: 'plain' | 'blocks'): Model {
  const defined = (model.blocks ?? []).filter((one) => one.type !== type)
  const kind = model.blocks?.find((one) => one.type === type)?.extends
  if (kind === undefined) return model
  const withoutType = defined.length > 0 ? { ...model, blocks: defined } : (() => {
    const { blocks: _gone, ...rest } = model
    return rest
  })()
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
