import { treeProblems, uniqueNameInSystem } from './systems.ts'
import type { Saved, SavedV2, StoredDiagram, SystemRecord } from './storage.ts'

/*
 * The migration from diagrams that knew nothing of systems to one tree per system. The only links there were between
 * diagrams are the opens fields of blocks, so the tree is read out of them: a link becomes a parent pointer, the links
 * that cannot stand are dropped and told of, and every diagram lands in exactly one system. Nothing is thrown away:
 * as many diagrams come out as went in.
 */

/** Why a link could not stand, in the words of the report. */
export type DropReason = 'missing-target' | 'duplicate-parent' | 'cycle' | 'self-link'

export interface MigrationReport {
  /** The systems the migration made, each with how many diagrams it holds. */
  systems: { id: string; name: string; diagramCount: number }[]
  /** The systems that hold a single diagram, gathered for the report's own list. */
  standalone: { id: string; name: string }[]
  /** The links that were dropped, and why each could not stand, with the names the diagrams had then — the report may be read long after, when the tree has moved on. */
  dropped: { from: string; fromName: string; block: string; to: string; toName: string; reason: DropReason }[]
}

export interface ResolvedOpens {
  /** For each diagram with a surviving link: the block that opens it, which becomes its parent. */
  parentByDiagram: Map<string, { diagramId: string; blockId: string }>
  dropped: MigrationReport['dropped']
}

/** An opens link as it was found in a block, before anything is decided about it. */
interface Edge {
  from: string
  block: string
  to: string
}

/** When a diagram was made: the time in its id when it carries one (ids stamp the moment they are made), else the last save, else nothing. */
export function createdOf(id: string, diagrams: readonly StoredDiagram[]): number {
  // newDiagramId makes 'd' + the moment in base36 (eight figures in these years) + a short tail of the same.
  if (id.length === 14 && id[0] === 'd') {
    const time = Number.parseInt(id.slice(1, 9), 36)
    if (Number.isFinite(time) && time > 0) return time
  }
  return diagrams.find((diagram) => diagram.id === id)?.savedAt ?? 0
}

/** The order diagrams were made in, with the kept order to settle ties. */
const orderOf = (id: string, diagrams: readonly StoredDiagram[]): { time: number; index: number } => ({
  time: createdOf(id, diagrams),
  index: diagrams.findIndex((diagram) => diagram.id === id),
})

const madeAfter = (a: Edge, b: Edge, diagrams: readonly StoredDiagram[]): boolean => {
  const oa = orderOf(a.from, diagrams)
  const ob = orderOf(b.from, diagrams)
  return oa.time !== ob.time ? oa.time > ob.time : oa.index > ob.index
}

/**
 * Reads the tree out of the opens links. A link stands when its target is kept, is not its own diagram, is the only
 * one opening that target (the earliest-made diagram keeps it), and closes no circle — the closing edge of a circle,
 * made last, is dropped. What survives becomes parent pointers.
 */
export function resolveOpens(diagrams: readonly StoredDiagram[]): ResolvedOpens {
  const byId = new Map(diagrams.map((diagram) => [diagram.id, diagram]))
  // A dropped link is said with the names its diagrams had then: the report may be read long after.
  const droppedIn = (edge: Edge, reason: DropReason): MigrationReport['dropped'][number] => ({
    ...edge,
    fromName: byId.get(edge.from)?.name ?? edge.from,
    toName: byId.get(edge.to)?.name ?? edge.to,
    reason,
  })
  const dropped: MigrationReport['dropped'] = []
  const edges: Edge[] = []
  for (const diagram of diagrams) {
    for (const node of diagram.model.nodes) {
      const opens = (node as { opens?: unknown }).opens
      if (typeof opens === 'string' && opens !== '') edges.push({ from: diagram.id, block: node.id, to: opens })
    }
  }

  // A link that names a diagram nobody kept cannot stand.
  const known = edges.filter((edge) => byId.has(edge.to))
  for (const edge of edges) {
    if (!byId.has(edge.to)) dropped.push(droppedIn(edge, 'missing-target'))
  }
  // Nor can a diagram be the inside of itself.
  const notSelf = known.filter((edge) => edge.from !== edge.to)
  for (const edge of known) {
    if (edge.from === edge.to) dropped.push(droppedIn(edge, 'self-link'))
  }
  // One block opens one diagram: where two do, the diagram belongs to the one made first.
  const byTarget = new Map<string, Edge[]>()
  for (const edge of notSelf) byTarget.set(edge.to, [...(byTarget.get(edge.to) ?? []), edge])
  const kept: Edge[] = []
  for (const group of byTarget.values()) {
    const winner = group.reduce((best, edge) => (madeAfter(best, edge, diagrams) ? edge : best))
    kept.push(winner)
    for (const edge of group) {
      if (edge !== winner) dropped.push(droppedIn(edge, 'duplicate-parent'))
    }
  }

  const parentBy = new Map(kept.map((edge) => [edge.to, { diagramId: edge.from, blockId: edge.block }]))

  // Circles cannot stand in a tree: drop the closing edge whose source was made last, and look again.
  for (;;) {
    const walked = new Set<string>()
    const loop = findLoop(parentBy, diagrams, walked)
    if (loop === null) break
    // A parent pointer says who the parent is; the edge it came from says who opened whom.
    const cycleEdges = loop.map((member) => {
      const pointer = parentBy.get(member)!
      return { member, edge: { from: pointer.diagramId, block: pointer.blockId, to: member } }
    })
    const closer = cycleEdges.reduce((worst, one) => (madeAfter(worst.edge, one.edge, diagrams) ? worst : one))
    dropped.push(droppedIn({ from: closer.edge.from, block: closer.edge.block, to: closer.member }, 'cycle'))
    parentBy.delete(closer.member)
  }

  return { parentByDiagram: parentBy, dropped }
}

/** One circle of parent pointers, or null when what is left stands in a tree. */
function findLoop(
  parentBy: Map<string, { diagramId: string; blockId: string }>,
  diagrams: readonly StoredDiagram[],
  walked: Set<string>,
): string[] | null {
  for (const diagram of diagrams) {
    if (walked.has(diagram.id) || !parentBy.has(diagram.id)) continue
    const path: string[] = []
    const at = new Map<string, number>()
    let current: string | undefined = diagram.id
    while (current !== undefined && parentBy.has(current)) {
      if (at.has(current)) {
        for (const id of path) walked.add(id)
        return path.slice(at.get(current)!)
      }
      at.set(current, path.length)
      path.push(current)
      current = parentBy.get(current)!.diagramId
    }
    for (const id of path) walked.add(id)
  }
  return null
}

/** Everything beneath a diagram when the parents are known, the diagram itself left out. */
function beneath(id: string, parentBy: Map<string, { diagramId: string; blockId: string }>): string[] {
  const byParent = new Map<string, string[]>()
  for (const [member, parent] of parentBy) byParent.set(parent.diagramId, [...(byParent.get(parent.diagramId) ?? []), member])
  const ids: string[] = []
  const walk = (of: string): void => {
    for (const child of byParent.get(of) ?? []) {
      ids.push(child)
      walk(child)
    }
  }
  walk(id)
  return ids
}

/**
 * Turns a save from before systems into one with them: a system per diagram that nothing opens, named after it, with
 * the diagrams beneath it hanging from the blocks that opened them. The old opens field comes off every block, names
 * are made to stand alone within a system, and what the report has to say is gathered on the way. The tree that comes
 * out stands; a migration that would not is a fault, and is raised for the caller to restore what was kept.
 */
export function migrateToSystems(previous: SavedV2): { saved: Saved; report: MigrationReport } {
  const diagrams = previous.diagrams
  const { parentByDiagram, dropped } = resolveOpens(diagrams)

  // The old field stays beside the new parents for now: recorded scenario steps still read it, and
  // it comes off with the rest of the opens reading in a later change (the change, step 6, deferred).
  const bare = diagrams

  // One system per diagram nothing opens, named after it; the system keeps the id of its root, so a second run of the
  // same store gives the same ids.
  const byId = new Map(bare.map((diagram) => [diagram.id, diagram]))
  const systems: Record<string, SystemRecord> = {}
  for (const diagram of bare) {
    if (parentByDiagram.has(diagram.id)) continue
    const members = [diagram.id, ...beneath(diagram.id, parentByDiagram)]
    const times = members.map((id) => byId.get(id)?.savedAt ?? 0)
    systems[diagram.id] = {
      id: diagram.id,
      name: diagram.name,
      rootDiagramId: diagram.id,
      createdAt: new Date(Math.min(...times)).toISOString(),
      updatedAt: new Date(Math.max(...times)).toISOString(),
    }
  }

  const placed = bare.map((diagram) => ({ ...diagram, systemId: systemOf(diagram.id, parentByDiagram), parent: parentByDiagram.get(diagram.id) ?? null }))

  // Within a system, names stand alone: the first keeps its name, the next gets " (2)".
  const taken = new Map<string, string[]>()
  const named = placed.map((diagram) => {
    const mine = taken.get(diagram.systemId) ?? []
    const name = uniqueNameInSystem(diagram.name, mine)
    taken.set(diagram.systemId, [...mine, name])
    return { ...diagram, name }
  })

  const open = typeof previous.open === 'string' && named.some((diagram) => diagram.id === previous.open) ? previous.open : named[0]?.id ?? null
  const saved: Saved = {
    version: 3,
    open,
    prefs: previous.prefs,
    diagrams: named,
    systems,
    ...(open === null || systems[systemOf(open, parentByDiagram)] === undefined ? {} : { lastOpenedSystemId: systemOf(open, parentByDiagram) }),
    ...(previous.trail === undefined ? {} : { trail: previous.trail }),
  }

  const problems = treeProblems(saved)
  if (problems.length > 0) {
    throw new Error(`The migration made a tree that does not stand: ${problems.map((problem) => problem.detail).join(' ')}`)
  }

  const report: MigrationReport = {
    systems: Object.values(systems).map((system) => ({ id: system.id, name: system.name, diagramCount: named.filter((diagram) => diagram.systemId === system.id).length })),
    standalone: Object.values(systems)
      .filter((system) => named.filter((diagram) => diagram.systemId === system.id).length === 1)
      .map((system) => ({ id: system.id, name: system.name })),
    dropped,
  }
  return { saved, report }
}

/** The id of the system a diagram lands in: its own when nothing opens it, else its first ancestor that nothing opens. */
function systemOf(id: string, parentBy: Map<string, { diagramId: string; blockId: string }>): string {
  let current = id
  const seen = new Set<string>([current])
  while (parentBy.has(current)) {
    current = parentBy.get(current)!.diagramId
    if (seen.has(current)) break
    seen.add(current)
  }
  return current
}
