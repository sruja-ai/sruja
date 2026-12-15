import { mergeFindings, runRules } from '../rules/engine.ts'
import type { PackManifest } from '../packs/types.ts'
import type { StoredDiagram } from './storage.ts'
import type { DiagramLevel } from '../model/levels.ts'
import { isCheckedStale } from '../model/checked.ts'
import type { DiagramChecked, Model } from '../model/types.ts'

/*
 * The system map (spec 19, N.2). A system is the diagram at the top — the one no other diagram
 * opens — plus every diagram its blocks open, all the way down. The tree is read from `opens`
 * alone. A loop is shown once; a diagram two parents open stands under both. Diagrams that belong
 * to no system on show are listed after the tree, under "Not linked".
 */

/** One row of the map: a diagram, with the diagrams beneath it. */
export type MapRow = {
  id: string
  name: string
  level: DiagramLevel | undefined
  /** How many open questions this diagram asks, counting those not put aside. */
  questions: number
  /** The same diagram, under another parent: shown under both, and marked. */
  shared: boolean
  /** How many levels lie below this one, following `opens`. */
  depthBelow: number
  /** When the diagram was last marked as checked, if recorded. */
  checked?: DiagramChecked
  /** True when the diagram has a checked record older than 90 days (spec 19, N.5). */
  stale?: boolean
  children: MapRow[]
}

export type SystemMap = {
  /** The system of the diagram on show: its top, and everything below it. Nothing when there is no diagram. */
  root: MapRow | null
  /** Diagrams kept here that are not in that system. */
  unlinked: MapRow[]
}

/** What a map row needs of a diagram: its name, its C4 level, how many open questions it asks, and its checked status. */
export type RowFacts = { name: string; level: DiagramLevel | undefined; questions: number; checked?: DiagramChecked; stale?: boolean }

/**
 * Builds the map around the diagram on show. `facts` says what each diagram is called, its C4
 * level and how many open questions it asks. The tree follows `opens` alone; nothing new is stored.
 */
export function systemMapOf(diagrams: readonly StoredDiagram[], focusId: string | null, facts: (diagram: StoredDiagram) => RowFacts): SystemMap {
  const byId = new Map(diagrams.map((diagram) => [diagram.id, diagram]))
  if (focusId === null || !byId.has(focusId)) {
    return { root: null, unlinked: diagrams.map((diagram) => leafRow(diagram, facts(diagram))) }
  }

  const top = topOf(diagrams, focusId)
  const root = branch(top, byId, facts, new Set(), 0, false)
  markShared(root)
  const inSystem = new Set(collectIds(root))
  const unlinked = diagrams.filter((diagram) => !inSystem.has(diagram.id)).map((diagram) => leafRow(diagram, facts(diagram)))
  return { root, unlinked }
}

/**
 * The top of the system the diagram belongs to: the one no other diagram opens, reached by walking
 * up through the blocks that open this one. A diagram nothing opens is its own top. A cycle with no
 * top is hung off the diagram asked for, so the map never runs in a circle.
 */
export function topOf(diagrams: readonly StoredDiagram[], id: string): string {
  const parentsOf = (target: string) => diagrams.filter((diagram) => diagram.model.nodes.some((node) => node.opens === target)).map((diagram) => diagram.id)
  const seen = new Set<string>([id])
  let at = id
  for (;;) {
    const every = parentsOf(at)
    if (every.length === 0) return at
    const next = every.find((parent) => !seen.has(parent))
    // Everything that opens this one has been seen: a cycle with no top. The first of them in the
    // list stands at its head, so the same cycle always hangs off the same diagram.
    if (next === undefined) return [...every].sort()[0] ?? id
    seen.add(next)
    at = next
  }
}

/**
 * Every diagram in the system that `focusId` belongs to, starting from its top and walking down
 * through `opens`, each diagram once. Nothing when `focusId` is not among `diagrams`.
 */
export function systemDiagrams(diagrams: readonly StoredDiagram[], focusId: string): StoredDiagram[] {
  const byId = new Map(diagrams.map((diagram) => [diagram.id, diagram]))
  if (!byId.has(focusId)) return []
  return membersFrom(byId, topOf(diagrams, focusId))
}

/**
 * The same diagrams grouped by the system they belong to, each group with its top first. Used by
 * the diagrams list at the top.
 */
export function systemsOf(diagrams: readonly StoredDiagram[]): { top: StoredDiagram; members: StoredDiagram[] }[] {
  const byId = new Map(diagrams.map((diagram) => [diagram.id, diagram]))
  // A diagram that opens another, and is opened by it, hangs off whichever is asked for first unless
  // one canonical top is chosen for the cycle. Members are claimed so a diagram is listed once.
  const claimed = new Set<string>()
  const groups: { top: StoredDiagram; members: StoredDiagram[] }[] = []
  for (const diagram of diagrams) {
    if (claimed.has(diagram.id)) continue
    const topId = topOf(diagrams, diagram.id)
    const top = byId.get(topId)
    if (!top) continue
    const members = membersFrom(byId, topId)
    // A group whose diagrams are already listed is left out, so nothing appears twice.
    if (members.every((one) => claimed.has(one.id))) continue
    for (const one of members) claimed.add(one.id)
    groups.push({ top, members })
  }
  return groups
}

function membersFrom(byId: ReadonlyMap<string, StoredDiagram>, topId: string): StoredDiagram[] {
  const seen = new Set<string>()
  const members: StoredDiagram[] = []
  const walk = (id: string) => {
    if (seen.has(id)) return
    seen.add(id)
    const one = byId.get(id)
    if (!one) return
    members.push(one)
    for (const node of one.model.nodes) if (node.opens !== undefined) walk(node.opens)
  }
  walk(topId)
  return members
}

/**
 * Open questions of a diagram: what the rules ask that has not been put aside. Cached by the
 * diagram's id and when it was saved, since every read of storage makes new model objects.
 */
const asked = new Map<string, number>()
const LIVE_QUESTIONS = new WeakMap<Model, number>()
/** How many counts are kept before the oldest are given up. */
const ASKED_LIMIT = 500

export function openQuestionsOf(model: Model, packs: readonly PackManifest[], cacheKey?: string): number {
  // A live model (the diagram on screen) is counted on the object itself: its savedAt lags behind
  // the edits until the next autosave, so a key of id@savedAt would answer with the last save's count.
  if (cacheKey === undefined) {
    const was = LIVE_QUESTIONS.get(model)
    if (was !== undefined) return was
    const now = mergeFindings(runRules(model, packs)).length
    LIVE_QUESTIONS.set(model, now)
    return now
  }
  const was = asked.get(cacheKey)
  if (was !== undefined) return was
  const now = mergeFindings(runRules(model, packs)).length
  if (asked.size >= ASKED_LIMIT) asked.clear()
  asked.set(cacheKey, now)
  return now
}

/** The facts a map row shows, worked out from one diagram. */
export function factsOf(diagram: StoredDiagram, packsOf: (model: Model) => readonly PackManifest[], live = false): RowFacts {
  const checked = diagram.model.checked
  return {
    name: diagram.name,
    level: diagram.model.level,
    questions: openQuestionsOf(diagram.model, packsOf(diagram.model), live ? undefined : `${diagram.id}@${diagram.savedAt}`),
    ...(checked ? { checked, stale: isCheckedStale(checked) } : {}),
  }
}

function leafRow(diagram: StoredDiagram, said: RowFacts): MapRow {
  return {
    id: diagram.id,
    name: said.name,
    level: said.level,
    questions: said.questions,
    shared: false,
    depthBelow: 0,
    ...(said.checked ? { checked: said.checked } : {}),
    ...(said.stale ? { stale: true } : {}),
    children: [],
  }
}

function branch(id: string, byId: ReadonlyMap<string, StoredDiagram>, facts: (diagram: StoredDiagram) => RowFacts, seen: Set<string>, depth: number, shared: boolean): MapRow {
  const diagram = byId.get(id)
  if (!diagram) return { id, name: id, level: undefined, questions: 0, shared, depthBelow: 0, children: [] }
  const said = facts(diagram)
  // A loop comes back to a diagram already on this path: shown as a leaf, so the map does not hang.
  if (seen.has(id) || depth > 256) return { ...leafRow(diagram, said), shared: true }
  seen.add(id)
  const opened = new Set<string>()
  for (const node of diagram.model.nodes) if (node.opens !== undefined) opened.add(node.opens)
  const children = [...opened].map((childId) => branch(childId, byId, facts, seen, depth + 1, false))
  seen.delete(id)
  const depthBelow = children.length === 0 ? 0 : 1 + Math.max(...children.map((child) => child.depthBelow))
  return {
    id: diagram.id,
    name: said.name,
    level: said.level,
    questions: said.questions,
    shared,
    depthBelow,
    ...(said.checked ? { checked: said.checked } : {}),
    ...(said.stale ? { stale: true } : {}),
    children,
  }
}

function collectIds(row: MapRow): string[] {
  return [row.id, ...row.children.flatMap(collectIds)]
}

/** A diagram two parents open stands under both, and is marked as the same diagram in each place. */
function markShared(root: MapRow): void {
  const counts = new Map<string, number>()
  const walk = (row: MapRow) => {
    counts.set(row.id, (counts.get(row.id) ?? 0) + 1)
    for (const child of row.children) walk(child)
  }
  walk(root)
  const mark = (row: MapRow) => {
    if ((counts.get(row.id) ?? 0) > 1) row.shared = true
    for (const child of row.children) mark(child)
  }
  mark(root)
}
