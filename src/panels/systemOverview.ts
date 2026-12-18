import { interactionOf } from '../model/connections.ts'
import { INTERACTIONS } from '../model/connections.ts'
import { kindOf } from '../model/groups.ts'
import { isStandIn } from '../model/standIn.ts'
import type { DiagramLevel } from '../model/levels.ts'
import type { Model, ModelEdge, ModelNode } from '../model/types.ts'
import { isKindOf, typeLabel } from '../packs/resolve.ts'
import type { PackManifest } from '../packs/types.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { systemDiagrams } from '../io/systemMap.ts'

/*
 * What the system overview reads out of the kept diagrams: the system as one thing — its diagrams
 * in tree order with their counts — and the context around it, either the authored system-context
 * drawing or one derived from the diagrams beneath it. Nothing here writes: the overview is a
 * reading, and opening it must not change a byte of the model. The rules and the evidence records
 * are read the way the rest of the app reads them, never changed here.
 */

/** Where a look lands: a diagram of the system, and a block in it when one is meant. */
export type OverviewTarget = { diagramId: string; blockId?: string }

/** One diagram of the system, as the overview's navigator names it. */
export type OverviewDiagramRow = {
  id: string
  name: string
  level: DiagramLevel | undefined
  /** The diagram this one is the inside of, when it hangs under another. */
  parentId: string | null
  /** The block of the parent that opens this diagram. */
  parentBlockId: string | null
  depth: number
  /** How many blocks are drawn here, stand-ins, notes and groups left out. */
  blocks: number
  /** Open questions, counted the way the review counts them. */
  questions: number
}

/** The system of the diagram on show, as one reading. */
export type OverviewSystem = {
  name: string
  rootDiagramId: string
  currentDiagramId: string
  /** From the top down, each diagram after the one it hangs under. */
  diagrams: OverviewDiagramRow[]
  blocks: number
  questions: number
}

/** The whole reading the overview shows, of the system and the context around it. */
export type OverviewData = {
  system: OverviewSystem
  /** The same diagrams the rows stand for, so a row can list the blocks drawn in its diagram. */
  members: readonly StoredDiagram[]
}

export type OverviewOptions = {
  /** The system's name, when the systems kept here name one; the top diagram's name otherwise. */
  systemName?: string
  /** Open questions of one diagram, counted the way the review counts them. */
  questionsOf?: (diagram: StoredDiagram) => number
}

/**
 * The system the diagram on screen hangs in, from the diagrams kept with the live edits of the one
 * on show. Null when nothing is open, so the overview shows its empty state instead.
 */
export function overviewDataOf(diagrams: readonly StoredDiagram[], focusId: string | null, options: OverviewOptions = {}): OverviewData | null {
  if (focusId === null) return null
  const members = systemDiagrams(diagrams, focusId)
  const root = members[0]
  if (!root) return null

  const rows: OverviewDiagramRow[] = []
  // The members come from the top down with each diagram after its parent, so a parent's depth is
  // settled by the time its child is read.
  const depthOf = new Map<string, number>([[root.id, 0]])
  let blocks = 0
  let questions = 0
  for (const diagram of members) {
    const depth = depthOf.get(diagram.id) ?? 0
    const rowBlocks = countBlocksOf(diagram.model)
    const rowQuestions = options.questionsOf?.(diagram) ?? 0
    blocks += rowBlocks
    questions += rowQuestions
    rows.push({
      id: diagram.id,
      name: diagram.name,
      level: diagram.model.level,
      parentId: diagram.parent?.diagramId ?? null,
      parentBlockId: diagram.parent?.blockId ?? null,
      depth,
      blocks: rowBlocks,
      questions: rowQuestions,
    })
    for (const child of members) if (child.parent?.diagramId === diagram.id) depthOf.set(child.id, depth + 1)
  }

  return {
    system: {
      name: options.systemName?.trim() || root.name,
      rootDiagramId: root.id,
      currentDiagramId: focusId,
      diagrams: rows,
      blocks,
      questions,
    },
    members,
  }
}

/** How many blocks a drawing holds, stand-ins, notes and groups left out: the parts of the system. */
export function countBlocksOf(model: Pick<Model, 'nodes'>): number {
  return model.nodes.filter((node) => kindOf(node) === 'block' && !isStandIn(node)).length
}

/** One block of a drawing, as a navigator lists it: its name, its type in words, and what it opens. */
export type OverviewBlockRow = { id: string; name: string; typeLabel: string; opens: string | undefined }

/**
 * The blocks of one drawing, in reading order down and across the canvas, stand-ins, notes and
 * groups left out. Custom block types are named by the packs that define them.
 */
export function blockRowsOf(model: Model, packs: readonly PackManifest[]): OverviewBlockRow[] {
  const at = (node: ModelNode) => {
    const place = model.layout[node.id]
    return place ? place.y * 10000 + place.x : Number.POSITIVE_INFINITY
  }
  return model.nodes
    .filter((node) => kindOf(node) === 'block' && !isStandIn(node))
    .toSorted((first, second) => at(first) - at(second))
    .map((node) => ({ id: node.id, name: node.name, typeLabel: typeLabel(packs, node.type), opens: node.opens }))
}

/** What a participant of the context is: a person, an app of theirs, the system itself, or something outside it. */
export type ContextRole = 'person' | 'client' | 'system' | 'external'

/** One participant of the context: who or what it is, and how it joins the system. */
export type ContextParticipant = {
  id: string
  name: string
  role: ContextRole
  /** The pack's own name for the block type behind the role, when it is not the core one. */
  typeLabel: string | null
  /** True when nothing joins it to the system directly: it is reached through another participant. */
  indirect: boolean
  /** True when no connection at all is drawn to it. It stands alone, and the view says so. */
  unconnected: boolean
  /** Where opening it lands, or null when there is nothing to open: it stands for the whole system. */
  target: OverviewTarget | null
}

/** A drawn connection between two participants, as the context joins them. */
export type ContextRelation = {
  id: string
  from: string
  to: string
  /** The few words the drawing gives the connection: its label, or what the interaction does. */
  label: string
}

/** The context around the system: the participants, how they join, and where the reading came from. */
export type SystemContext = {
  /** True when it is the authored system-context drawing; false when it is derived from the rest. */
  authored: boolean
  participants: ContextParticipant[]
  relations: ContextRelation[]
  /**
   * People, apps and dependencies the rest of the system has that the authored context does not
   * name. Empty for a derived context, which is read from every diagram already.
   */
  unshown: ContextParticipant[]
}

/** The role a block plays in the context, or null when it belongs to the inside of the system. */
function roleOf(packs: readonly PackManifest[], node: ModelNode): ContextRole | null {
  if (isKindOf(packs, node.type, 'user')) return 'person'
  if (isKindOf(packs, node.type, 'client')) return 'client'
  if (isKindOf(packs, node.type, 'externalSystem')) return 'external'
  if (isKindOf(packs, node.type, 'softwareSystem')) return 'system'
  return null
}

/** The words a connection carries on the context: what was written, or what the interaction does. */
function relationLabel(edge: Pick<ModelEdge, 'label' | 'props'>): string {
  const written = edge.label?.trim()
  if (written) return written
  return INTERACTIONS.find((known) => known.value === interactionOf(edge))?.word ?? ''
}

/** The context participants of one drawing, in the order they are drawn. */
function participantsOfDiagram(diagram: StoredDiagram, packs: readonly PackManifest[]): ContextParticipant[] {
  const found: ContextParticipant[] = []
  for (const node of diagram.model.nodes) {
    if (kindOf(node) !== 'block' || isStandIn(node)) continue
    const role = roleOf(packs, node)
    if (role === null) continue
    found.push({
      id: `${diagram.id}:${node.id}`,
      name: node.name,
      role,
      typeLabel: typeLabel(packs, node.type),
      indirect: false,
      unconnected: false,
      target: { diagramId: diagram.id, blockId: node.id },
    })
  }
  return found
}

/**
 * The context around the system the diagram on screen hangs in. The authored system-context
 * drawing stands for itself when the top diagram is one and names the system; anything else is
 * derived from the people, apps and outside systems the whole system draws, joined to one box that
 * stands for the system. Either way the joins are the drawn connections, with their direction,
 * and a participant reached only through another is marked as indirect.
 */
export function systemContextOf(members: readonly StoredDiagram[], packsOf: (model: Model) => readonly PackManifest[]): SystemContext {
  const root = members[0]
  if (!root) return { authored: false, participants: [], relations: [], unshown: [] }
  const packs = packsOf(root.model)

  const authored = root.model.level === 'system-context' && participantsOfDiagram(root, packs).some((one) => one.role === 'system')
  if (authored) return authoredContext(members, packsOf)
  return derivedContext(members, packsOf)
}

/** The context of an authored system-context drawing, with what the rest of the system adds besides. */
function authoredContext(members: readonly StoredDiagram[], packsOf: (model: Model) => readonly PackManifest[]): SystemContext {
  const root = members[0]!
  const participants = participantsOfDiagram(root, packsOf(root.model))
  const byNodeId = new Map(participants.map((one) => [one.target?.blockId ?? '', one.id]))
  const relations: ContextRelation[] = []
  for (const edge of root.model.edges) {
    const from = byNodeId.get(edge.from)
    const to = byNodeId.get(edge.to)
    if (from === undefined || to === undefined) continue
    relations.push({ id: edge.id, from, to, label: relationLabel(edge) })
  }
  markReach(participants, relations)

  // What the deeper drawings add that the context does not name: the same roles, once each by name.
  const named = new Set(participants.map((one) => one.name.trim().toLowerCase()))
  const unshown: ContextParticipant[] = []
  const seen = new Set<string>()
  for (const diagram of members.slice(1)) {
    const otherPacks = packsOf(diagram.model)
    for (const one of participantsOfDiagram(diagram, otherPacks)) {
      if (one.role === 'system') continue
      const key = `${one.role}\n${one.name.trim().toLowerCase()}`
      if (named.has(one.name.trim().toLowerCase()) || seen.has(key)) continue
      seen.add(key)
      unshown.push(one)
    }
  }
  return { authored: true, participants, relations, unshown }
}

/** The id of the one box that stands for the whole system in a derived context. */
const SYSTEM_ID = 'overview-system'

/** A derived context: the roles of every drawing joined to one box that stands for the system. */
function derivedContext(members: readonly StoredDiagram[], packsOf: (model: Model) => readonly PackManifest[]): SystemContext {
  const root = members[0]
  if (!root) return { authored: false, participants: [], relations: [], unshown: [] }

  const byKey = new Map<string, string>()
  const people: ContextParticipant[] = []
  const clients: ContextParticipant[] = []
  const outside: ContextParticipant[] = []
  // Which drawn block stands for which participant, per diagram.
  const locals = new Map<string, Map<string, string>>()

  for (const diagram of members) {
    const packs = packsOf(diagram.model)
    const local = new Map<string, string>()
    locals.set(diagram.id, local)
    for (const node of diagram.model.nodes) {
      if (kindOf(node) !== 'block' || isStandIn(node)) continue
      const role = roleOf(packs, node)
      if (role === null || role === 'system') continue
      const key = `${role}\n${node.name.trim().toLowerCase()}`
      const known = byKey.get(key)
      if (known !== undefined) {
        local.set(node.id, known)
        continue
      }
      const one: ContextParticipant = {
        id: `${diagram.id}:${node.id}`,
        name: node.name,
        role,
        typeLabel: typeLabel(packs, node.type),
        indirect: false,
        unconnected: false,
        target: { diagramId: diagram.id, blockId: node.id },
      }
      byKey.set(key, one.id)
      local.set(node.id, one.id)
      if (role === 'person') people.push(one)
      else if (role === 'client') clients.push(one)
      else outside.push(one)
    }
  }

  const system: ContextParticipant = { id: SYSTEM_ID, name: root.name, role: 'system', typeLabel: null, indirect: false, unconnected: false, target: { diagramId: root.id } }
  const participants = [...people, ...clients, system, ...outside]

  const relations: ContextRelation[] = []
  const added = new Set<string>()
  const add = (from: string, to: string, label: string) => {
    const key = `${from}\n${to}\n${label}`
    if (added.has(key)) return
    added.add(key)
    relations.push({ id: key, from, to, label })
  }
  for (const diagram of members) {
    const local = locals.get(diagram.id)!
    // The drawn blocks of this diagram that no participant stands for: they are the inside of the system here.
    const inside = new Set(
      diagram.model.nodes.filter((node) => kindOf(node) === 'block' && !isStandIn(node) && !local.has(node.id)).map((node) => node.id),
    )
    for (const edge of diagram.model.edges) {
      const label = relationLabel(edge)
      const from = local.get(edge.from)
      const to = local.get(edge.to)
      if (from !== undefined && to !== undefined) add(from, to, label)
      else if (from !== undefined && inside.has(edge.to)) add(from, SYSTEM_ID, label)
      else if (to !== undefined && inside.has(edge.from)) add(SYSTEM_ID, to, label)
    }
  }
  markReach(participants, relations)
  return { authored: false, participants, relations, unshown: [] }
}

/**
 * Says of each participant how it joins the system: straight from a drawn connection to a box of
 * the system, through another participant (indirect), or through nothing at all (unconnected).
 */
function markReach(participants: ContextParticipant[], relations: ContextRelation[]): void {
  const systemIds = new Set(participants.filter((one) => one.role === 'system').map((one) => one.id))
  const joins = new Map<string, string[]>()
  for (const relation of relations) {
    joins.set(relation.from, [...(joins.get(relation.from) ?? []), relation.to])
    joins.set(relation.to, [...(joins.get(relation.to) ?? []), relation.from])
  }
  const direct = new Set<string>()
  for (const relation of relations) {
    if (systemIds.has(relation.from) && !systemIds.has(relation.to)) direct.add(relation.to)
    if (systemIds.has(relation.to) && !systemIds.has(relation.from)) direct.add(relation.from)
  }
  // Everything the system reaches, itself first, then across the joins.
  const reached = new Set(systemIds)
  const queue = [...systemIds]
  while (queue.length > 0) {
    const at = queue.shift()!
    for (const next of joins.get(at) ?? []) {
      if (reached.has(next)) continue
      reached.add(next)
      queue.push(next)
    }
  }
  for (const one of participants) {
    if (systemIds.has(one.id)) continue
    one.indirect = !direct.has(one.id) && reached.has(one.id)
    one.unconnected = !relations.some((relation) => relation.from === one.id || relation.to === one.id)
  }
}

/** The context as the first glance shows it: the system, the people and the outside dependencies,
    with the apps of the people folded into the joins they carry — a person reaches the system
    through their app, so the join is drawn from the person straight to the system, carrying the
    first hop's words, and the apps stand behind the ask that unfolds the whole context. When even
    that is more than a first glance should hold, the least-joined stand behind the same ask.
    Nothing is lost: the full, unfolded context is always one press away. */
export function compactContextOf(context: SystemContext, cap = 12): { shown: SystemContext; hidden: number } {
  const systemIds = new Set(context.participants.filter((one) => one.role === 'system').map((one) => one.id))
  const clients = new Set(context.participants.filter((one) => one.role === 'client').map((one) => one.id))
  const joins = new Map<string, ContextRelation[]>()
  for (const relation of context.relations) joins.set(relation.from, [...(joins.get(relation.from) ?? []), relation])

  // Which people reach the system through nothing but apps, and the words of their first hop.
  const reached = new Map<string, { systemId: string; label: string | null }>()
  for (const one of context.participants) {
    if (one.role !== 'person') continue
    let at = one.id
    let label: string | null = null
    const seen = new Set<string>([at])
    for (;;) {
      const onward = (joins.get(at) ?? []).filter((relation) => !seen.has(relation.to))
      const next = onward.find((relation) => systemIds.has(relation.to)) ?? onward.find((relation) => clients.has(relation.to))
      if (next === undefined) break
      label ??= next.label.trim() === '' ? null : next.label
      seen.add(next.to)
      at = next.to
      if (systemIds.has(next.to)) {
        reached.set(one.id, { systemId: at, label })
        break
      }
    }
  }

  // The apps are folded into the joins they carry, so the compact map holds no client boxes.
  const shown = context.participants.filter((one) => one.role !== 'client')
  const hidden = context.participants.length - shown.length
  const shownIds = new Set(shown.map((one) => one.id))

  const relations: ContextRelation[] = []
  const added = new Set<string>()
  const add = (from: string, to: string, label: string) => {
    const key = `${from}\n${to}\n${label}`
    if (added.has(key) || !shownIds.has(from) || !shownIds.has(to)) return
    added.add(key)
    relations.push({ id: `c${relations.length}`, from, to, label })
  }
  for (const relation of context.relations) {
    // A reaching person's join is drawn straight to the system, with the first hop's words.
    const through = reached.get(relation.from)
    if (through !== undefined && clients.has(relation.to)) {
      add(relation.from, through.systemId, through.label ?? '')
      continue
    }
    add(relation.from, relation.to, relation.label)
  }

  const compact: SystemContext = { authored: context.authored, participants: context.participants.filter((one) => shownIds.has(one.id)), relations, unshown: context.unshown }
  if (compact.participants.length <= cap) return { shown: compact, hidden }

  // More than a first glance should hold: the system, the people and the most-joined of the rest
  // stand; the least-joined wait behind the ask that unfolds them.
  const degree = new Map<string, number>()
  for (const relation of relations) {
    degree.set(relation.from, (degree.get(relation.from) ?? 0) + 1)
    degree.set(relation.to, (degree.get(relation.to) ?? 0) + 1)
  }
  const always = compact.participants.filter((one) => one.role === 'system' || one.role === 'person')
  const rest = compact.participants.filter((one) => one.role !== 'system' && one.role !== 'person').toSorted((first, second) => (degree.get(second.id) ?? 0) - (degree.get(first.id) ?? 0))
  const room = Math.max(cap - always.length, 0)
  const kept = new Set(rest.slice(0, room).map((one) => one.id))
  const trimmed: SystemContext = {
    authored: context.authored,
    participants: [...always, ...rest.filter((one) => kept.has(one.id))],
    relations: relations.filter((relation) => kept.has(relation.from) && kept.has(relation.to)),
    unshown: context.unshown,
  }
  return { shown: trimmed, hidden: hidden + rest.length - kept.size }
}
