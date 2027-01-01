import { policiesOf } from './appliedPolicies.ts'
import { freshId, GROUP_PREFIX, idPrefix, nextId, recordTargets, takenIds, targetOf } from './defaults.ts'
import { cleanEdgeLayout, translateEdgeWaypoints } from './edgeLayout.ts'
import { forget, repointBlocks, repointEdges } from './flowTargets.ts'
import { belowOf } from './levels.ts'
import { absoluteOf, boundsOf, descendants, isGroup, rectOf, storedOf } from './groups.ts'
import type { Rect } from './groups.ts'
import { isRecord } from './guards.ts'
import { forgetLinkedSystems, linkedSystemsAmong } from './linkedSystems.ts'
import type { Layout, Model, ModelEdge, ModelNode } from './types.ts'
import type { PackManifest } from '../packs/types.ts'

/*
 * Diagrams that say more about a block. A diagram is tidied by hand, so rather than let one grow
 * until it is busy, the blocks of one area are drawn in a diagram of their own, which a block or a
 * group in the first one opens. What is here works out how such a diagram begins, so that the
 * connections to the rest are not lost. Nothing is moved beyond that: where things go from there is
 * left to the person drawing.
 */

/** What is around a block: the blocks that feed it, and the blocks it feeds. */
export type Around = { feeds: ModelNode[]; fed: ModelNode[] }

/** What is around a block, each listed once, with what is higher up on the canvas first. */
export function aroundOf(model: Model, id: string): Around {
  const feeds = new Map<string, ModelNode>()
  const fed = new Map<string, ModelNode>()
  for (const edge of model.edges) {
    if (edge.from === edge.to) continue
    if (edge.to === id) found(model, feeds, edge.from)
    if (edge.from === id) found(model, fed, edge.to)
  }
  // A block that both feeds and is fed stands on one side only: with what feeds.
  for (const feed of feeds.keys()) fed.delete(feed)
  return { feeds: higherFirst(model, feeds), fed: higherFirst(model, fed) }
}

function found(model: Model, blocks: Map<string, ModelNode>, id: string): void {
  const node = model.nodes.find((candidate) => candidate.id === id)
  if (node) blocks.set(node.id, node)
}

function higherFirst(model: Model, blocks: Map<string, ModelNode>): ModelNode[] {
  const place = (node: ModelNode) => absoluteOf(model, node.id)
  return [...blocks.values()].sort((a, b) => place(a).y - place(b).y || place(a).x - place(b).x)
}

/* Where the frame of a new diagram sits, with the room left around it for what feeds the block and what it feeds. */
const FRAME = { x: 280, y: 0, w: 480, h: 320 }
/** Between a column of stand-ins and what is beside it. */
const ROOM = 80
/** Between two blocks stacked in a column. */
const COLUMN_GAP = 32

/**
 * The diagram a block's own diagram begins with: a frame named after the block, where its parts
 * go; what feeds the block in a column on the left; and what it feeds in a column on the right.
 * Each of those is a stand-in for the block where it is drawn in full, and opens that diagram.
 * Nothing is joined yet: the parts are still to be drawn. With `around` off, only the frame is made.
 */
export function detailStart(parent: Model, blockId: string, parentId: string, packs: readonly PackManifest[], options: { around?: boolean } = {}): Model {
  const id = freshId(new Set())
  const block = parent.nodes.find((node) => node.id === blockId)
  const frame: ModelNode = { id: id(GROUP_PREFIX), type: 'group', name: block?.name ?? 'Group 1', props: { kind: 'generic' } }
  const around = block && options.around !== false ? aroundOf(parent, blockId) : { feeds: [], fed: [] }
  const middle = FRAME.y + FRAME.h / 2
  const column = (nodes: readonly ModelNode[]): Placed[] => nodes.map((node) => standIn(parent, node, parentId, id(idPrefix(packs, node.type)), middle))

  const left = column(around.feeds)
  const right = column(around.fed)
  const layout: Record<string, Layout> = { [frame.id]: FRAME }
  placeInColumn(left, 0, layout)
  placeInColumn(right, FRAME.x + FRAME.w + ROOM, layout)

  const model: Model = { version: 1, nodes: [frame, ...left.map((one) => one.node), ...right.map((one) => one.node)], edges: [], layout, dismissed: [], packs: parent.packs }
  carryBlockTypes(model, parent)
  if (parent.layers) model.layers = parent.layers
  // The diagram of a block's parts is drawn at the level below the one this diagram is drawn at (spec 12).
  const level = belowOf(parent.level)
  if (level !== undefined) model.level = level
  return model
}

/** The size of the group left behind when blocks move to a diagram of their own. */
const LEFT_BEHIND = { w: 240, h: 72 }

/** Moving blocks to a diagram of their own: what is left in the diagram they came from, and the new diagram. */
export type Extraction = { parent: Model; detail: Model }

/**
 * Moves blocks to a diagram of their own. What is inside a group among them goes with it. In the
 * diagram they came from, one group takes their place and opens the new diagram, and every
 * connection that reached them from outside reaches that group. In the new diagram the blocks keep
 * their places in relation to each other, and each block outside that was joined to one of them has
 * a stand-in on the left or the right, joined as it was, which opens the diagram it came from.
 * Nothing is given back when nothing named is in the diagram.
 */
export function extract(
  model: Model,
  ids: readonly string[],
  detail: { id: string; name: string },
  parent: { id: string },
  packs: readonly PackManifest[],
): Extraction | undefined {
  const named = model.nodes.filter((node) => ids.includes(node.id))
  const going = new Set([...named.map((node) => node.id), ...named.filter(isGroup).flatMap((group) => descendants(model, group.id))])
  if (going.size === 0) return undefined
  // Where they are together decides where the group left behind goes, and where each stand-in stands.
  const outermost = model.nodes.filter((node) => going.has(node.id) && (node.parent === undefined || !going.has(node.parent)))
  const first = outermost[0]
  // The group goes inside the group the blocks all sat in, if there was one, and in the one layer they all shared.
  const shared = commonGroupOf(model, outermost)
  const layer = first && outermost.every((node) => node.layer === first.layer) ? first.layer : undefined
  // A group that is left with nothing in it goes too, so no empty frame is left behind. The one the new group goes into still holds something.
  const gone = new Set([...going, ...emptiedBy(model, going, shared)])

  const region = boundsOf(outermost.map((node) => rectOf(model, node.id))) as Rect
  const inside = (edge: ModelEdge) => going.has(edge.from) && going.has(edge.to)
  const boundary = model.edges.filter((edge) => going.has(edge.from) !== going.has(edge.to))
  // Of a connection that crosses the edge of what is moving: the block that stays, and the one that goes.
  const outsideOf = (edge: ModelEdge) => (going.has(edge.from) ? edge.to : edge.from)
  const insideOf = (edge: ModelEdge) => (going.has(edge.from) ? edge.from : edge.to)

  /* ---- The new diagram ---- */

  // Nothing in either diagram is given an id that anything had before: an id always means the same thing.
  const id = freshId(takenIds(model))
  const standIns = new Map<string, Placed & { side: 'left' | 'right' }>()
  for (const edge of boundary) {
    const other = outsideOf(edge)
    const node = model.nodes.find((candidate) => candidate.id === other)
    if (!node || standIns.has(other)) continue
    // One that feeds the blocks stands on the left; one that is fed by them, on the right.
    standIns.set(other, { ...standIn(model, node, parent.id, id(idPrefix(packs, node.type))), side: going.has(edge.from) ? 'right' : 'left' })

  }
  // Each stands beside the middle of the blocks it is joined to, as far as that can be made one place.
  for (const [other, one] of standIns) {
    const middles = boundary.filter((edge) => outsideOf(edge) === other).map((edge) => {
      const inner = insideOf(edge)
      return absoluteOf(model, inner).y + storedOf(model, inner).h / 2
    })
    one.at = Math.round(middles.reduce((sum, middle) => sum + middle, 0) / middles.length - region.y - one.h / 2)
  }

  // Each block keeps its place on the canvas, now from the corner of the area the blocks took up, with room made on the left for what feeds them.
  // One inside a group that moves too keeps its place in that group, which is where it was already.
  const moved = model.nodes.filter((node) => going.has(node.id)).map((node) => (node.parent !== undefined && going.has(node.parent) ? node : withoutParent(node)))
  const leftWidth = Math.max(0, ...[...standIns.values()].filter((one) => one.side === 'left').map((one) => one.w))
  const shift = leftWidth > 0 ? leftWidth + ROOM : 0
  const layout: Record<string, Layout> = {}
  for (const node of moved) {
    const kept = node.parent === undefined ? undefined : model.layout[node.id]
    if (kept) {
      layout[node.id] = kept
      continue
    }
    const at = absoluteOf(model, node.id)
    const { w, h } = storedOf(model, node.id)
    layout[node.id] = { x: at.x - region.x + shift, y: at.y - region.y, w, h }
  }
  const column = (side: 'left' | 'right') => [...standIns.values()].filter((one) => one.side === side).map((one) => ({ ...one, at: Math.max(0, one.at) }))
  placeInColumn(column('left'), 0, layout)
  placeInColumn(column('right'), region.w + shift + ROOM, layout)

  // What joined two blocks that moved is kept as it was. What crossed the edge is made again, to the stand-in, carrying what it carried.
  const inner = model.edges.filter(inside)
  const movedConnections = new Set(inner.map((edge) => edge.id))
  const taken = new Set(model.edges.map((edge) => edge.id))
  const standInFor = (outside: string) => standIns.get(outside)?.node.id ?? outside
  const madeAgain = new Map<string, string>()
  const edges: ModelEdge[] = [
    ...inner,
    ...boundary.map((edge) => {
      const id = freshId(taken)('e')
      madeAgain.set(edge.id, id)
      return { ...edge, id, from: going.has(edge.from) ? edge.from : standInFor(edge.from), to: going.has(edge.to) ? edge.to : standInFor(edge.to) }
    }),
  ]
  const innerEdgeLayout = cleanEdgeLayout(
    model.edgeLayout
      ? Object.fromEntries(
          [...movedConnections].flatMap((edgeId) => {
            const shifted = translateEdgeWaypoints(model.edgeLayout?.[edgeId], shift - region.x, -region.y)
            return shifted ? [[edgeId, shifted] as const] : []
          }),
        )
      : undefined,
    movedConnections,
  )
  const newDiagram: Model = {
    version: 1,
    nodes: [...moved, ...[...standIns.values()].map((one) => one.node)],
    edges,
    layout,
    ...(innerEdgeLayout ? { edgeLayout: innerEdgeLayout } : {}),
    // A question put aside for a block or a connection that moved is put aside there too. One put aside for a connection that crossed
    // the edge is put aside for the one made in its place.
    dismissed: model.dismissed.flatMap((key) => {
      const target = targetOf(key)
      if (going.has(target) || movedConnections.has(target)) return [key]
      const again = madeAgain.get(target)
      return again === undefined ? [] : [key.slice(0, key.length - target.length) + again]
    }),
    packs: model.packs,
  }
  carryBlockTypes(newDiagram, model)
  if (model.layers) newDiagram.layers = model.layers
  const matches = model.resourceMatches ?? []
  const movedMatches = matches.filter((match) => going.has(match.block))
  const keptMatches = matches.filter((match) => !going.has(match.block))
  if (movedMatches.length > 0) newDiagram.resourceMatches = movedMatches
  const movedSystems = linkedSystemsAmong(model, going)
  if (movedSystems.length > 0) newDiagram.linkedSystems = movedSystems
  // The records of a policy check go with what they are about. Those of a connection that crossed the edge stay with it, as an exception covers one target only.
  const [movedRecords, keptRecords]: [unknown[], unknown[]] = [[], []]
  for (const { record, target } of recordTargets(model)) (going.has(target as string) || movedConnections.has(target as string) ? movedRecords : keptRecords).push(record)
  if (movedRecords.length > 0) newDiagram.policyRecords = movedRecords
  // Each policy a moved record names goes along and stays here too, or the record would say that its policy was removed.
  const namedPolicies = new Set(movedRecords.map((record) => (isRecord(record) ? record.policy : undefined)))
  const movedPolicies = policiesOf(model).filter((policy) => namedPolicies.has(policy.id))
  if (movedPolicies.length > 0) newDiagram.policies = movedPolicies

  /* ---- The diagram they came from ---- */

  const group: ModelNode = {
    id: nextId(model, GROUP_PREFIX),
    type: 'group',
    name: detail.name,
    props: { kind: 'generic' },
    ...(shared === undefined ? {} : { parent: shared }),
    ...(layer === undefined ? {} : { layer }),
    opens: detail.id,
  }
  // It sits in the middle of the area the blocks took up.
  const origin = shared === undefined ? { x: 0, y: 0 } : absoluteOf(model, shared)
  const groupLayout: Layout = { x: region.x + region.w / 2 - LEFT_BEHIND.w / 2 - origin.x, y: region.y + region.h / 2 - LEFT_BEHIND.h / 2 - origin.y, ...LEFT_BEHIND }

  const nodes: ModelNode[] = []
  let placed = false
  for (const node of model.nodes) {
    // The group takes the place of the first block that went, so it comes before anything that sits inside it.
    if (!placed && going.has(node.id)) {
      nodes.push(group)
      placed = true
    }
    if (!gone.has(node.id)) nodes.push(node)
  }

  // A connection that reached a block that went now reaches the group. Two that now join the same
  // two blocks in the same way are one, and a step that travelled one of them travels the other.
  const merged = new Map<string, string>()
  const seen = new Map<string, ModelEdge>()
  const rewired = boundary
    .map((edge) => ({ ...edge, from: going.has(edge.from) ? group.id : edge.from, to: going.has(edge.to) ? group.id : edge.to }))
    .filter((edge) => {
      const key = JSON.stringify([edge.from, edge.to, edge.props, edge.line, edge.label])
      const kept = seen.get(key)
      if (kept) merged.set(edge.id, kept.id)
      else seen.set(key, edge)
      return kept === undefined
    })
  // A step that lit a block that went, or marked it down, now does so to the group in its place, so the story still plays here.
  const standsFor = new Map<string, string>(([...going].map((id) => [id, group.id] as const)))
  const boundaryIds = new Set(boundary.map((edge) => edge.id))
  const remainingEdgeIds = new Set([
    ...model.edges.filter((edge) => !going.has(edge.from) && !going.has(edge.to)).map((edge) => edge.id),
    ...rewired.map((edge) => edge.id),
  ])
  const parentEdgeLayout = cleanEdgeLayout(
    model.edgeLayout
      ? Object.fromEntries(Object.entries(model.edgeLayout).filter(([edgeId]) => remainingEdgeIds.has(edgeId) && !boundaryIds.has(edgeId)))
      : undefined,
    remainingEdgeIds,
  )
  const parentBase: Model = {
    ...forgetLinkedSystems(model, gone),
    nodes,
    layout: { ...Object.fromEntries(Object.entries(model.layout).filter(([id]) => !gone.has(id))), [group.id]: groupLayout },
    edges: [...model.edges.filter((edge) => !going.has(edge.from) && !going.has(edge.to)), ...rewired],
    // A question put aside for a block or a connection that moved is put aside in the other diagram, not here.
    dismissed: model.dismissed.filter((key) => !gone.has(targetOf(key)) && !movedConnections.has(targetOf(key))),
    ...(movedMatches.length > 0 ? { resourceMatches: keptMatches.length > 0 ? keptMatches : undefined } : {}),
    ...(movedRecords.length > 0 ? { policyRecords: keptRecords.length > 0 ? keptRecords : undefined } : {}),
  }
  if (parentEdgeLayout) parentBase.edgeLayout = parentEdgeLayout
  else delete parentBase.edgeLayout
  const leftBehind = forget(repointBlocks(parentBase, standsFor),
    [...gone],
    // A step loses the connections that moved with the blocks.
    [...movedConnections],
  )

  return { parent: repointEdges(leftBehind, merged), detail: newDiagram }
}

/** The groups that would be left with nothing in them once these blocks go. A group can be emptied by a group inside it going; `kept` is one that will hold the group left behind. */
function emptiedBy(model: Model, going: ReadonlySet<string>, kept: string | undefined): Set<string> {
  const emptied = new Set<string>()
  for (let found = true; found; ) {
    found = false
    for (const node of model.nodes) {
      if (!isGroup(node) || going.has(node.id) || node.id === kept || emptied.has(node.id)) continue
      const inside = model.nodes.filter((child) => child.parent === node.id)
      if (inside.length > 0 && inside.every((child) => going.has(child.id) || emptied.has(child.id))) {
        emptied.add(node.id)
        found = true
      }
    }
  }
  return emptied
}

/** The group every block named sits inside, counting the groups within groups: the nearest such one. Nothing when they share none. */
function commonGroupOf(model: Model, nodes: readonly ModelNode[]): string | undefined {
  const [first, ...rest] = nodes
  if (!first) return undefined
  // The groups above the first, nearest first.
  const above: string[] = []
  for (let at = first.parent; at !== undefined && !above.includes(at); at = model.nodes.find((node) => node.id === at)?.parent) above.push(at)
  // A block sits inside a group when that is its own group, or one above its own group.
  const sitsIn = (node: ModelNode, group: string) => groupsAbove(model, node).includes(group)
  return above.find((group) => rest.every((node) => sitsIn(node, group)))
}

function groupsAbove(model: Model, node: ModelNode): string[] {
  const found: string[] = []
  for (let at = node.parent; at !== undefined && !found.includes(at); at = model.nodes.find((above) => above.id === at)?.parent) found.push(at)
  return found
}

type Placed = { node: ModelNode; w: number; h: number; at: number }

/** A copy of a block for another diagram: at the top level, with an id of its own, opening the diagram it came from. */
function standIn(model: Model, node: ModelNode, parentId: string, id: string, at = 0): Placed {
  const { w, h } = storedOf(model, node.id)
  return { node: { ...withoutParent(node), id, opens: parentId, standIn: { diagram: parentId, block: node.id } }, w, h, at: at - h / 2 }
}

function withoutParent({ parent: _group, ...rest }: ModelNode): ModelNode {
  return rest
}

/**
 * Puts a column of blocks where each asked to be, as well as can be: none sits on another, the
 * column is centred where they asked, and none starts above the canvas. Writes each into the layout.
 */
function placeInColumn(column: readonly Placed[], x: number, layout: Record<string, Layout>): void {
  const order = column.map((one, index) => ({ ...one, index })).sort((a, b) => a.at - b.at)
  const [first, last] = [order[0], order.at(-1)]
  if (!first || !last) return

  // From the top down, each is where it asked to be, or just under the one above it.
  const tops: number[] = new Array(column.length).fill(0)
  let below = Number.NEGATIVE_INFINITY
  for (const one of order) {
    tops[one.index] = Math.max(one.at, below)
    below = tops[one.index]! + one.h + COLUMN_GAP
  }
  // The column as a whole is moved so that its middle is where the blocks asked theirs to be, and never above the canvas.
  const height = tops[last.index]! + last.h - tops[first.index]!
  const middle = column.reduce((sum, one) => sum + one.at + one.h / 2, 0) / column.length
  const moved = tops.map((top) => top + middle - height / 2 - tops[first.index]!)
  const above = Math.min(...moved)
  column.forEach((one, index) => {
    layout[one.node.id] = { x, y: Math.round(moved[index]! - Math.min(0, above)), w: one.w, h: one.h }
  })
}

/** Child diagrams keep the types available where they were made, including the types of stand-ins. */
function carryBlockTypes(child: Model, parent: Model): void {
  if (parent.blocks) child.blocks = parent.blocks
  if (parent.blockShapes) child.blockShapes = parent.blockShapes
  if (parent.blockSources) child.blockSources = parent.blockSources
}
