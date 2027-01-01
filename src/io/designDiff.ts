import type { Comment, Flow, Model, ModelEdge, ModelNode } from '../model/types.ts'
import type { StoredDiagram } from './storage.ts'
import { matchConnections } from './lostRetryEvidence.ts'
import { isRecord } from '../model/guards.ts'
import { linkedSystemEntries } from '../model/linkedSystems.ts'

/**
 * What moved between two versions of one drawing, matched by id (story W.2): the blocks and connections that
 * came and went, the ones that kept their id and changed their name or their meaning, and the drawings a block
 * now opens beneath. Where a block sits is not what it means, so a move into a group is nothing here, and
 * neither is how a connection is drawn. The drawing's own comments and flows are part of it too: what was
 * said beside the drawing, and the stories it tells, went out with the version they were written in.
 *
 * This knows nothing of packs or questions: what a change settles is the other review's case, said by
 * `compareDesigns`, and the two are joined by whoever says the change to someone.
 */
export type DesignDiff = {
  /** Blocks the later version has that the earlier one did not. */
  blocksAdded: ModelNode[]
  /** Blocks the earlier version had that the later one does not. */
  blocksRemoved: ModelNode[]
  /** Blocks that kept their id and changed their name: one change, not a removal and an addition. */
  blocksRenamed: { before: ModelNode; after: ModelNode }[]
  /** Connections the later version has that the earlier one did not. */
  connectionsAdded: ModelEdge[]
  /** Connections the earlier version had that the later one does not. */
  connectionsRemoved: ModelEdge[]
  /** Connections that kept their id and changed their meaning: the blocks they join, a property of theirs, or the few words on them. */
  connectionsChanged: { before: ModelEdge; after: ModelEdge }[]
  /** Blocks whose `opens` names a drawing the earlier version opened from nowhere: what is beneath is new. */
  diagramsBeneathAdded: ModelNode[]
  /** Blocks that kept their id and changed their type, settings, layer, about or notes. One that was also renamed is in `blocksRenamed` too. */
  blocksChanged: { before: ModelNode; after: ModelNode }[]
  /** Blocks on both sides that now stand for another published system, or no longer for one. */
  linkedSystemsChanged: ModelNode[]
  /** Comments the later version has that the earlier one did not. */
  commentsAdded: Comment[]
  /** Comments the earlier version had that the later one does not. */
  commentsRemoved: Comment[]
  /** Comments that kept their id and moved: other words, another writer or time, or another place pinned to. */
  commentsChanged: { before: Comment; after: Comment }[]
  /** Flows the later version has that the earlier one did not. */
  flowsAdded: Flow[]
  /** Flows the earlier version had that the later one does not. */
  flowsRemoved: Flow[]
  /** Flows that kept their id and moved: another name, or steps that came, went or changed. */
  flowsChanged: { before: Flow; after: Flow }[]
}

/**
 * Whether two property values are the same. A value may be a list (what data a block carries), and
 * two lists that read the same are not the same object once one has been through JSON: a snapshot
 * read back must not look changed.
 */
export function sameValue(one: unknown, other: unknown): boolean {
  if (one === other) return true
  if (Array.isArray(one) && Array.isArray(other)) return one.length === other.length && one.every((item, at) => sameValue(item, other[at]))
  if (isRecord(one) && isRecord(other)) {
    const keys = new Set([...Object.keys(one), ...Object.keys(other)])
    return [...keys].every((key) => sameValue(one[key], other[key]))
  }
  return false
}

/** The keys a kept connection changed: its properties, and `label` when the words on it changed. The blocks it joins are compared by `endsMoved`. How the line is drawn alone is not a change. */
export function changedKeysOf(before: ModelEdge, after: ModelEdge): string[] {
  const keys = new Set([...Object.keys(before.props), ...Object.keys(after.props)])
  const changed = [...keys].filter((key) => !sameValue(before.props[key], after.props[key]))
  if (before.id !== after.id) changed.unshift(`ID ${before.id} → ${after.id}`)
  if (before.label !== after.label) changed.push('label')
  return changed
}

/** Whether a kept connection was reversed or now joins other blocks. */
export function endsMoved({ before, after }: { before: ModelEdge; after: ModelEdge }): boolean {
  return before.from !== after.from || before.to !== after.to
}

/** The keys a kept block changed: its properties, notes, layer and about. Its type and name are compared on their own. */
export function changedKeysOfBlock(before: ModelNode, after: ModelNode): string[] {
  const keys = new Set([...Object.keys(before.props ?? {}), ...Object.keys(after.props ?? {})])
  const changed = [...keys].filter((key) => !sameValue((before.props ?? {})[key], (after.props ?? {})[key]))
  if ((before.notes ?? '') !== (after.notes ?? '')) changed.push('notes')
  if ((before.layer ?? '') !== (after.layer ?? '')) changed.push('layer')
  if (!sameValue(before.about ?? {}, after.about ?? {})) changed.push('about')
  return changed
}

/** Whether a comment stands as it did, its id aside: whose words they are, when they were written, what they say, and what they are pinned to. */
function sameComment(before: Comment, after: Comment): boolean {
  return before.target === after.target && before.author === after.author && before.at === after.at && before.text === after.text
}

/** Whether a flow stands as it did, its id aside: its name, the steps it tells, and where it branches from. */
function sameFlow(before: Flow, after: Flow): boolean {
  return before.name === after.name && JSON.stringify(before.steps) === JSON.stringify(after.steps) && (before.base ?? '') === (after.base ?? '') && (before.branchAfter ?? '') === (after.branchAfter ?? '')
}

/** Report a unique reimport as one structural change instead of claiming reachability was lost. */
export function reviewDiff(before: Model, after: Model): DesignDiff {
  const diff = diffDesigns(before, after)
  if (!diff.connectionsAdded.length || !diff.connectionsRemoved.length) return diff
  const oldIds = new Set<string>()
  const newIds = new Set<string>()
  for (const { earlier, later } of matchConnections({ edges: diff.connectionsRemoved }, { edges: diff.connectionsAdded })) {
    if (earlier.length !== 1 || later.length !== 1) continue
    oldIds.add(earlier[0]!.id)
    newIds.add(later[0]!.id)
    diff.connectionsChanged.push({ before: earlier[0]!, after: later[0]! })
  }
  diff.connectionsRemoved = diff.connectionsRemoved.filter(edge => !oldIds.has(edge.id))
  diff.connectionsAdded = diff.connectionsAdded.filter(edge => !newIds.has(edge.id))
  return diff
}

/** What changed between two versions of one drawing, matched by id. Pure, synchronous, and asked nothing about packs or questions. */
export function diffDesigns(before: Model, after: Model): DesignDiff {
  const beforeBlocks = new Map(before.nodes.map((node) => [node.id, node]))
  const afterBlocks = new Map(after.nodes.map((node) => [node.id, node]))
  const beforeConnections = new Map(before.edges.map((edge) => [edge.id, edge]))
  const afterConnections = new Map(after.edges.map((edge) => [edge.id, edge]))
  const openedBefore = new Set(before.nodes.flatMap((node) => (node.opens === undefined ? [] : [node.opens])))
  const linksByBlock = (model: Model) => new Map(linkedSystemEntries(model).map(item => [item.block, JSON.stringify(item)]))
  const beforeLinks = linksByBlock(before)
  const afterLinks = linksByBlock(after)
  const beforeComments = new Map((before.comments ?? []).map((one) => [one.id, one]))
  const afterComments = new Map((after.comments ?? []).map((one) => [one.id, one]))
  const beforeFlows = new Map((before.flows ?? []).map((one) => [one.id, one]))
  const afterFlows = new Map((after.flows ?? []).map((one) => [one.id, one]))
  return {
    blocksAdded: after.nodes.filter((node) => !beforeBlocks.has(node.id)),
    blocksRemoved: before.nodes.filter((node) => !afterBlocks.has(node.id)),
    blocksRenamed: after.nodes.flatMap((node) => {
      const was = beforeBlocks.get(node.id)
      return was !== undefined && was.name !== node.name ? [{ before: was, after: node }] : []
    }),
    connectionsAdded: after.edges.filter((edge) => !beforeConnections.has(edge.id)),
    connectionsRemoved: before.edges.filter((edge) => !afterConnections.has(edge.id)),
    connectionsChanged: after.edges.flatMap((edge) => {
      const was = beforeConnections.get(edge.id)
      return was !== undefined && (endsMoved({ before: was, after: edge }) || changedKeysOf(was, edge).length > 0) ? [{ before: was, after: edge }] : []
    }),
    diagramsBeneathAdded: after.nodes.filter((node) => node.opens !== undefined && !openedBefore.has(node.opens)),
    blocksChanged: after.nodes.flatMap((node) => {
      const was = beforeBlocks.get(node.id)
      return was !== undefined && (was.type !== node.type || changedKeysOfBlock(was, node).length > 0) ? [{ before: was, after: node }] : []
    }),
    linkedSystemsChanged: after.nodes.filter((node) => beforeBlocks.has(node.id) && beforeLinks.get(node.id) !== afterLinks.get(node.id)),
    commentsAdded: (after.comments ?? []).filter((one) => !beforeComments.has(one.id)),
    commentsRemoved: (before.comments ?? []).filter((one) => !afterComments.has(one.id)),
    commentsChanged: (after.comments ?? []).flatMap((one) => {
      const was = beforeComments.get(one.id)
      return was !== undefined && sameComment(was, one) === false ? [{ before: was, after: one }] : []
    }),
    flowsAdded: (after.flows ?? []).filter((one) => !beforeFlows.has(one.id)),
    flowsRemoved: (before.flows ?? []).filter((one) => !afterFlows.has(one.id)),
    flowsChanged: (after.flows ?? []).flatMap((one) => {
      const was = beforeFlows.get(one.id)
      return was !== undefined && sameFlow(was, one) === false ? [{ before: was, after: one }] : []
    }),
  }
}

/** Where a link or watcher notice opens in a shared system (spec 19 N.2b, spec 20). */
export type Landing = { diagram: string; block?: string; /** The system the shared file said the diagram belongs to, named as the file named it. */ system?: string }

/**
 * The block a watcher notice opens at, read from what moved (spec 20, deep links): the first added
 * block, else the first renamed one, else the far end of the first added or changed connection, else
 * the first block whose diagram beneath was added, or null when only blocks went away or nothing
 * structural changed.
 */
export function landingBlockOf(diff: DesignDiff): string | null {
  return (
    diff.blocksAdded[0]?.id ??
    diff.blocksRenamed[0]?.after.id ??
    diff.connectionsAdded[0]?.to ??
    diff.connectionsChanged[0]?.after.to ??
    diff.diagramsBeneathAdded[0]?.id ??
    null
  )
}

/** The collections of a drawing that have no order of their own stand in one settled order: blocks, connections, comments and flows by their id, and the questions put aside as their keys sort. */
function normalizedModelOf(model: Model): Model {
  const byId = (one: { id: string }, other: { id: string }) => (one.id < other.id ? -1 : one.id > other.id ? 1 : 0)
  return {
    ...model,
    nodes: [...model.nodes].sort(byId),
    edges: [...model.edges].sort(byId),
    ...(model.comments === undefined ? {} : { comments: [...model.comments].sort(byId) }),
    ...(model.flows === undefined ? {} : { flows: [...model.flows].sort(byId) }),
    dismissed: [...model.dismissed].sort(),
  }
}

/** The text of a value: every object's keys in one order, whatever order they were written in. Arrays stand as they are, save where the drawing's own collections were settled. */
function stableTextOf(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableTextOf).join(',')}]`
  if (typeof value === 'object' && value !== null) {
    // JSON omits undefined object fields (e.g. a retained block's parent), but preserves explicit nulls.
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, held]) => held !== undefined)
      .sort(([one], [other]) => (one < other ? -1 : one > other ? 1 : 0))
    return `{${entries.map(([key, held]) => `${JSON.stringify(key)}:${stableTextOf(held)}`).join(',')}}`
  }
  return value === undefined ? 'null' : JSON.stringify(value)
}

/** One drawing as a link carries it, read without being trusted: what went out and what is kept are both of this shape, and the browser's own bookkeeping (its view, its save times) is not part of it. */
export type PublishedEntry = { id?: unknown; name?: unknown; systemId?: unknown; parent?: unknown; model?: unknown }

/** The text of what a publish carried for one drawing: its name, its place, and its content as it stands. Same text, same content — whatever order anything was written in, and however the browser's own records of it differ. */
export function publishedTextOf(entry: PublishedEntry): string {
  return stableTextOf({
    id: entry.id,
    name: entry.name,
    systemId: entry.systemId ?? '',
    parent: entry.parent ?? null,
    model: normalizedModelOf(entry.model as Model),
  })
}

/** What went out beside what is kept now, said as one fact: whether the link's drawings are exactly what this browser has, and how many differ. A drawing that went out and is kept here no more differs of its own, and so does one kept that never went out; the browser's view and save times say nothing either way. */
export function publishedAside(published: readonly PublishedEntry[], kept: readonly StoredDiagram[]): { same: boolean; drawings: number } {
  let drawings = 0
  const keptById = new Map(kept.map((one) => [one.id, one]))
  const publishedIds = new Set<string>()
  for (const one of published) {
    if (typeof one.id !== 'string' || one.id === '') {
      drawings += 1
      continue
    }
    publishedIds.add(one.id)
    const has = keptById.get(one.id)
    if (has === undefined || publishedTextOf(one) !== publishedTextOf(has)) drawings += 1
  }
  for (const one of kept) if (!publishedIds.has(one.id)) drawings += 1
  return { same: drawings === 0, drawings }
}
