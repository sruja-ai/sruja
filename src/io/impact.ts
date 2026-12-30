import type { Props } from '../model/types.ts'
import type { ModelEdge } from '../model/types.ts'
import { dependentEndOf, interactionOf } from '../model/connections.ts'
import { standInRef } from '../model/standIn.ts'
import { childOfBlock, hangOfBlock } from './systems.ts'
import type { StoredDiagram } from './storage.ts'

/*
 * Change impact (roadmap #170): who depends on a block, and what it depends on, across the system on
 * show — with the path behind each answer, so the reader can judge it, and nothing said with more
 * certainty than the drawing supports. Containment is never a dependency; a stand-in and the block it
 * stands for are one runtime thing; and a cycle is reported once, not walked forever.
 */

/** How a connection reaches, in the words the review uses for it. */
export type EdgeKind = 'sync' | 'async' | 'event' | 'queued' | 'read' | 'write' | 'read-write' | 'stream' | 'uses' | 'implements' | 'depends' | 'unclear'

/** One block on a path, with the connection that joins it to the next block on the way. */
export type ImpactStep = {
  diagramId: string
  blockId: string
  name: string
  /** The drawing that owns this edge, when requested. Both endpoints may be stand-ins. */
  edgeDiagramId?: string
  edgeId?: string
  edgeKind?: EdgeKind
}

/** One answer: the blocks between the one asked about and a dependent (or dependency), the dependent first. */
export type ImpactPath = { steps: ImpactStep[] }

/** A linked diagram this system does not hold, named by the block that opens it. */
export type MissingLink = { diagramId: string; from: string }

/** A kept diagram a block carries as a named view: a place to look, not a dependency (roadmap #199). */
export type ImpactView = { diagramId: string; from: string; label: string }

/** The impact of a change to one block: who it could affect, what it leans on, what is missing, where things go round, and the views to look at. */
export type ImpactResult = {
  dependents: ImpactPath[]
  dependencies: ImpactPath[]
  missing: MissingLink[]
  cycles: string[][]
  /** Kept named views of the blocks the impact touches, each once: navigation, not a path. */
  views: ImpactView[]
}

/** How a connection reaches. One saved before connections said what they do is read as the rest of the app reads it. */
export function edgeKindOf(props: Props): EdgeKind {
  switch (interactionOf({ props })) {
    case 'call':
      return props.call === 'async' ? 'async' : 'sync'
    case 'sends':
      return 'event'
    case 'takes':
      return 'queued'
    case 'reads':
      return 'read'
    case 'writes':
      return 'write'
    case 'read-write':
      return 'read-write'
    case 'stream':
      return 'stream'
    case 'uses':
      return 'uses'
    case 'implements':
      return 'implements'
    case 'depends':
      return 'depends'
    default:
      return 'unclear'
  }
}

type Bridge = { diagramId: string; blockId: string }

/** A path, with the key of what it leads to: one of the blocks or connections asked about. */
type PathToStart = ImpactPath & { start: string }

/** One runtime place a block is drawn, and where it really lives when it stands for another. */
type Place = { diagramId: string; blockId: string; name: string }

/** The graph the traversal walks: one runtime node per block, stand-ins merged into their originals. */
type Graph = {
  /** From where a block is drawn to its runtime node: itself, or the original a stand-in stands for. */
  canonical: Map<string, string>
  /** From each runtime node, the connections to what it depends on. */
  out: Map<string, TraversalEdge[]>
  /** From each runtime node, the connections to what depends on it. */
  in: Map<string, TraversalEdge[]>
  /** From each runtime node, the nodes its arrows point to as drawn, which is the way a cycle is read. */
  arrows: Map<string, string[]>
  placeOf: Map<string, Place>
  order: Map<string, number>
  parentOf: Map<string, Bridge>
  /** From each runtime node, the diagrams its block opens or carries as named views, once each. */
  opensOf: Map<string, { diagramId: string; from: string; present: boolean }[]>
  /** From each runtime node, the named views it declares, kept here or not, with the label it gave each. */
  viewsOf: Map<string, { diagramId: string; from: string; label: string; present: boolean }[]>
}

type TraversalEdge = {
  edgeDiagramId?: string
  to: string
  edgeId: string
  kind: EdgeKind
  /** Where the far end is drawn, which may be a stand-in rather than the runtime node itself. */
  drawn: Place
}

const keyOf = (diagramId: string, blockId: string) => `${diagramId}:${blockId}`

function buildGraph(diagrams: readonly StoredDiagram[], includeEdgeDiagram = false): Graph {
  const byDiagram = new Map(diagrams.map((diagram) => [diagram.id, diagram]))
  const canonical = new Map<string, string>()
  const graph: Graph = { canonical, out: new Map(), in: new Map(), arrows: new Map(), placeOf: new Map(), order: new Map(), parentOf: new Map(), opensOf: new Map(), viewsOf: new Map() }
  let order = 0

  for (const diagram of diagrams) {
    // Only the inside is a level of the same runtime thing, so only it bridges a block up to the
    // diagram's parent. A named view is a place beside it: walking up from there would claim a
    // dependency that the drawing does not have (roadmap #199).
    const bridge = diagram.parent !== null && hangOfBlock(diagram.parent.diagramId, diagram.parent.blockId, diagram.id, diagrams) === 'inside' ? diagram.parent : null
    for (const block of diagram.model.nodes) {
      const own = keyOf(diagram.id, block.id)
      graph.placeOf.set(own, { diagramId: diagram.id, blockId: block.id, name: block.name })
      graph.order.set(own, order++)
      canonical.set(own, own)
      const ref = standInRef(block)
      if (ref && byDiagram.has(ref.diagram) && byDiagram.get(ref.diagram)?.model.nodes.some((one) => one.id === ref.block)) {
        canonical.set(own, keyOf(ref.diagram, ref.block))
      }
      // What this block opens, the named views it carries beside it, and the block above it in the
      // system tree, are the known cross-diagram references. A diagram named twice is followed once.
      const links: { diagramId: string; from: string; present: boolean }[] = []
      const addLink = (diagramId: string) => {
        if (links.some((link) => link.diagramId === diagramId)) return
        links.push({ diagramId, from: block.name, present: byDiagram.has(diagramId) })
      }
      if (block.opens !== undefined) addLink(block.opens)
      for (const view of block.views ?? []) addLink(view.diagram)
      if (links.length > 0) graph.opensOf.set(own, links)
      // What it names as a view, kept or not, so a kept one can be offered as a place to look.
      const inside = childOfBlock(diagram.id, block.id, diagrams)
      const views: { diagramId: string; from: string; label: string; present: boolean }[] = []
      for (const view of block.views ?? []) {
        if (view.diagram === inside?.id || views.some((one) => one.diagramId === view.diagram)) continue
        views.push({ diagramId: view.diagram, from: block.name, label: view.label, present: byDiagram.has(view.diagram) })
      }
      if (views.length > 0) graph.viewsOf.set(own, views)
      if (bridge !== null) graph.parentOf.set(own, { diagramId: bridge.diagramId, blockId: bridge.blockId })
    }
  }

  const add = (from: string, to: string, edge: ModelEdge, drawnTo: Place) => {
    const kind = edgeKindOf(edge.props)
    const fromDrawn = graph.placeOf.get(from)
    if (!fromDrawn) return
    const source = includeEdgeDiagram ? { edgeDiagramId: drawnTo.diagramId } : {}
    const step: TraversalEdge = { to, edgeId: edge.id, kind, drawn: drawnTo, ...source }
    const outList = graph.out.get(from) ?? []
    outList.push(step)
    graph.out.set(from, outList)
    const inList = graph.in.get(to) ?? []
    inList.push({ to: from, edgeId: edge.id, kind, drawn: fromDrawn, ...source })
    graph.in.set(to, inList)
  }

  for (const diagram of diagrams) {
    for (const edge of diagram.model.edges) {
      const fromOwn = keyOf(diagram.id, edge.from)
      const toOwn = keyOf(diagram.id, edge.to)
      const fromCanon = canonical.get(fromOwn)
      const toCanon = canonical.get(toOwn)
      if (!fromCanon || !toCanon) continue
      graph.arrows.set(fromCanon, [...(graph.arrows.get(fromCanon) ?? []), toCanon])
      const isTailDependent = dependentEndOf(edge) === 'from'
      const drawn = graph.placeOf.get(isTailDependent ? toOwn : fromOwn)
      if (!drawn) continue
      if (isTailDependent) add(fromCanon, toCanon, edge, drawn)
      else add(toCanon, fromCanon, edge, drawn)
    }
  }

  // Neighbours come in the order the blocks are drawn, so a path reads in the drawing's own order.
  for (const list of [graph.out, graph.in]) {
    for (const [at, edges] of list) {
      edges.sort((one, other) => (graph.order.get(one.to) ?? 0) - (graph.order.get(other.to) ?? 0))
      void at
    }
  }
  for (const heads of graph.arrows.values()) heads.sort((one, other) => (graph.order.get(one) ?? 0) - (graph.order.get(other) ?? 0))
  return graph
}

/** A connection asked about: the node that depends on it is the first one reached. */
type AskedConnection = { key: string; dependent: string; edge: TraversalEdge }

/** Walks the graph from the blocks and connections given, breadth first, keeping the path behind every answer and never entering a node twice. */
function traverse(graph: Graph, starts: readonly string[], direction: 'in' | 'out', connections: readonly AskedConnection[] = []): { paths: PathToStart[]; missing: MissingLink[] } {
  const edges = direction === 'in' ? graph.in : graph.out
  const paths: PathToStart[] = []
  const missing: MissingLink[] = []
  const cameFrom = new Map<string, { from: string; edge: TraversalEdge }>()
  const seen = new Set<string>(starts)
  let frontier = [...seen]

  const pathTo = (at: string): PathToStart => {
    const chain: { at: string; edge: TraversalEdge }[] = []
    let walk = at
    // Only a start was reached from nowhere.
    for (let hop = cameFrom.get(walk); hop !== undefined; hop = cameFrom.get(walk)) {
      chain.push({ at: walk, edge: hop.edge })
      walk = hop.from
    }
    // The chain runs nearest-to-start first; the path reads the other way, the dependent first.
    const steps: ImpactStep[] = []
    for (const one of chain) {
      const place = graph.placeOf.get(one.at)
      if (!place) continue
      // Each step carries the connection that joins it to the next one towards the start.
      steps.push({ diagramId: place.diagramId, blockId: place.blockId, name: place.name, edgeId: one.edge.edgeId, edgeKind: one.edge.kind,
        ...(one.edge.edgeDiagramId && { edgeDiagramId: one.edge.edgeDiagramId }) })
    }
    return { steps, start: walk }
  }

  let asked = connections
  while (frontier.length > 0 || asked.length > 0) {
    const next: string[] = []
    for (const at of frontier) {
      const place = graph.placeOf.get(at)
      if (place) {
        const reached = pathTo(at)
        if (reached.steps.length > 0) paths.push(reached)
      }
      const links = edges.get(at) ?? []
      for (const edge of links) {
        if (seen.has(edge.to)) continue
        seen.add(edge.to)
        cameFrom.set(edge.to, { from: at, edge })
        next.push(edge.to)
      }
      // Cross a diagram boundary the only ways the drawing supports: up to the block whose inside this is,
      // and, for the block asked about or reached, a note of what it opens that is not kept here.
      const above = graph.parentOf.get(at)
      if (above !== undefined) {
        const upKey = keyOf(above.diagramId, above.blockId)
        if (graph.placeOf.has(upKey) && !seen.has(upKey)) {
          seen.add(upKey)
          cameFrom.set(upKey, { from: at, edge: { to: upKey, edgeId: '', kind: 'unclear', drawn: graph.placeOf.get(upKey)! } })
          next.push(upKey)
        }
      }
      const opens = graph.opensOf.get(at) ?? []
      for (const link of opens) {
        // A linked diagram that is not kept here is named, so the reader knows this path stops at the drawing's edge.
        if (!link.present) missing.push({ diagramId: link.diagramId, from: place?.name ?? link.from })
      }
    }
    // After the blocks, so what depends on a block asked about as well is said to lead to the block.
    for (const { key, dependent, edge } of asked) {
      if (seen.has(dependent)) continue
      seen.add(dependent)
      cameFrom.set(dependent, { from: key, edge })
      next.push(dependent)
    }
    asked = []
    frontier = next
  }
  return { paths, missing }
}

/** Where the lines go round in a circle, following the connections as they are drawn, each circle
    named once — and kept with the keys it is made of, so a namesake elsewhere is never mistaken for
    a member (the whole-PR review caught the match being made in display names). */
function cyclesOf(graph: Graph): { names: string[]; keys: string[] }[] {
  const found: { names: string[]; keys: string[] }[] = []
  const seenCycles = new Set<string>()
  const state = new Map<string, 0 | 1 | 2>()
  const stack: string[] = []

  const walk = (at: string): void => {
    state.set(at, 1)
    stack.push(at)
    for (const head of graph.arrows.get(at) ?? []) {
      const mark = state.get(head) ?? 0
      if (mark === 0) walk(head)
      else if (mark === 1) {
        const from = stack.indexOf(head)
        if (from >= 0) {
          const keys = stack.slice(from)
          const names = keys.map((key) => graph.placeOf.get(key)?.name ?? key)
          const id = [...keys].sort().join('|')
          if (!seenCycles.has(id)) {
            seenCycles.add(id)
            found.push({ names, keys })
          }
        }
      }
    }
    stack.pop()
    state.set(at, 2)
  }
  const ordered = [...graph.order.entries()].sort((one, other) => one[1] - other[1]).map(([key]) => key)
  for (const key of ordered) if ((state.get(key) ?? 0) === 0) walk(key)
  return found
}

/** Keeps the first mention of each diagram. */
const eachDiagramOnce = (missing: readonly MissingLink[]): MissingLink[] => [...new Map(missing.toReversed().map((one) => [one.diagramId, one])).values()].toReversed()

/** A dependent of several places asked about together, with the name of the one its path leads to. */
export type SharedDependent = ImpactPath & { reaches: string }

/** A block to ask about, with the name an answer calls it by. */
export type BlockPlace = { diagramId: string; blockId: string; name: string }

/** A connection to ask about, with the name an answer calls it by. */
export type ConnectionPlace = { diagramId: string; edge: ModelEdge; name: string }

/**
 * Returns what depends on any of the blocks and connections given, each dependent once by its shortest path. The blocks
 * themselves are never among them. The block at the dependent end of a connection is, unless it was asked about too.
 */
export function dependentsOf(
  diagrams: readonly StoredDiagram[],
  blocks: readonly BlockPlace[],
  connections: readonly ConnectionPlace[] = [],
): { dependents: SharedDependent[]; missing: MissingLink[] } {
  const graph = buildGraph(diagrams)
  const names = new Map<string, string>()
  const asked = connections.flatMap(({ diagramId, edge, name }): AskedConnection[] => {
    const drawn = graph.placeOf.get(keyOf(diagramId, edge[dependentEndOf(edge)]))
    const dependent = drawn && graph.canonical.get(keyOf(drawn.diagramId, drawn.blockId))
    if (!drawn || dependent === undefined) return []
    // Not the key of any block: an id of a diagram or a block is never empty.
    const key = `:${diagramId}:${edge.id}`
    names.set(key, name)
    return [{ key, dependent, edge: { to: dependent, edgeId: edge.id, kind: edgeKindOf(edge.props), drawn } }]
  })
  const starts = blocks.flatMap(({ diagramId, blockId, name }) => {
    const own = keyOf(diagramId, blockId)
    const key = graph.canonical.get(own)
    if (key === undefined) return []
    // A stand-in and its original are one start, called by the name of the original when both are asked about.
    if (key === own || !names.has(key)) names.set(key, name)
    return [key]
  })
  const { paths, missing } = traverse(graph, starts, 'in', asked)
  return {
    dependents: paths.map(({ steps, start }) => ({ steps, reaches: names.get(start) ?? start })),
    missing: eachDiagramOnce(missing),
  }
}

/**
 * The impact of a change to one block: who depends on it and what it depends on, each with its path;
 * the diagrams it opens that this system does not hold; and where the connections go round. Nothing
 * here predicts an outage — the paths say how a change could travel, and the reader decides.
 */
export function impactOf(diagrams: readonly StoredDiagram[], startDiagramId: string, blockId: string, options: { includeEdgeDiagram?: boolean } = {}): ImpactResult {
  const graph = buildGraph(diagrams, options.includeEdgeDiagram)
  const startKey = graph.canonical.get(keyOf(startDiagramId, blockId))
  if (startKey === undefined) return { dependents: [], dependencies: [], missing: [], cycles: [], views: [] }
  const down = traverse(graph, [startKey], 'in')
  const up = traverse(graph, [startKey], 'out')
  // Only circles the asked block's own web touches are said: a cycle elsewhere in the system is not
  // this change's story (the whole-PR review caught an unrelated block inheriting one).
  const affectedKeys = new Set<string>([startKey, ...down.paths.flatMap((path) => path.steps.map((step) => `${step.diagramId}:${step.blockId}`)), ...up.paths.flatMap((path) => path.steps.map((step) => `${step.diagramId}:${step.blockId}`))])
  // The kept views of the blocks the impact touches, each diagram once: places to look, not paths.
  const views: ImpactView[] = []
  const seenViews = new Set<string>()
  for (const key of affectedKeys) {
    for (const view of graph.viewsOf.get(key) ?? []) {
      if (!view.present || seenViews.has(view.diagramId)) continue
      seenViews.add(view.diagramId)
      views.push({ diagramId: view.diagramId, from: view.from, label: view.label })
    }
  }
  return {
    dependents: down.paths.map(({ steps }) => ({ steps })),
    dependencies: up.paths.map(({ steps }) => ({ steps })),
    missing: eachDiagramOnce([...down.missing, ...up.missing]),
    cycles: cyclesOf(graph).filter((ring) => ring.keys.some((key) => affectedKeys.has(key))).map((ring) => ring.names),
    views,
  }
}
