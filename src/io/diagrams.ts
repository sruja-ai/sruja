import { DEFAULT_VIEWPORT, UNTITLED_DIAGRAM, newDiagramId } from './storage.ts'
import type { DiagramParent, DiagramSummary, Saved, StoredDiagram, SystemId, SystemRecord } from './storage.ts'
import type { Model, Step } from '../model/types.ts'
import { dropDiagramSteps } from '../model/flows.ts'
import { isRef } from '../model/standIn.ts'
import { childrenOf, descendantIds, treeProblems, uniqueNameInSystem, viewedDiagramIds } from './systems.ts'
import { emptyModel } from '../model/defaults.ts'
import type { Viewport } from '@xyflow/react'

/*
 * The diagrams kept in this browser, as plain changes to what is saved. Nothing here touches the
 * storage itself, so each one can be tried out on a value.
 */

/** The name a system starts with. */
export const UNTITLED_SYSTEM = 'Untitled system'

export function summariesOf(saved: Saved): DiagramSummary[] {
  return saved.diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt }))
}

/** The diagram to open: the one marked, or else the first. */
export function openOf(saved: Saved): StoredDiagram | undefined {
  return saved.diagrams.find((diagram) => diagram.id === saved.open) ?? saved.diagrams[0]
}

/**
 * Puts a diagram among the saved ones and marks it open. One that is already there takes its own
 * place, so the list keeps the order the diagrams were made in.
 */
export function upsertDiagram(saved: Saved, diagram: StoredDiagram): Saved {
  const known = saved.diagrams.some((entry) => entry.id === diagram.id)
  const diagrams = known ? saved.diagrams.map((entry) => (entry.id === diagram.id ? diagram : entry)) : [...saved.diagrams, diagram]
  return { ...saved, diagrams, open: diagram.id }
}

export function renameDiagram(saved: Saved, id: string, name: string): Saved {
  return { ...saved, diagrams: saved.diagrams.map((diagram) => (diagram.id === id ? { ...diagram, name: name.trim() || UNTITLED_DIAGRAM } : diagram)) }
}

/** A copy of a diagram with its own id and the next free name of the form "Orders (2)". */
export function duplicateDiagram(saved: Saved, id: string, newId = newDiagramId()): { saved: Saved; copy: StoredDiagram } {
  const original = saved.diagrams.find((diagram) => diagram.id === id)
  const copy: StoredDiagram = {
    id: newId,
    name: uniqueDiagramName(saved, baseNameOf(original?.name ?? UNTITLED_DIAGRAM)),
    model: original?.model ?? { version: 1, nodes: [], edges: [], layout: {}, dismissed: [], packs: [] },
    viewport: original?.viewport ?? DEFAULT_VIEWPORT,
    savedAt: Date.now(),
    // A copy belongs to no system and no block yet; what duplicating means in a tree is decided with the store.
    systemId: '',
    parent: null,
  }
  return { saved: upsertDiagram(saved, copy), copy }
}

/** Takes a diagram away. `openNext` is the one to open instead, when the one that went was open. */
export function removeDiagram(saved: Saved, id: string): { saved: Saved; openNext: StoredDiagram | undefined } {
  const index = saved.diagrams.findIndex((diagram) => diagram.id === id)
  const diagrams = saved.diagrams.filter((diagram) => diagram.id !== id)
  // A system whose last diagram went has nothing left to hold, so its record goes too.
  const systems = Object.fromEntries(Object.entries(saved.systems).filter(([, system]) => diagrams.some((diagram) => diagram.systemId === system.id)))
  // The next in the list takes its place, or the one before if it was the last.
  const openNext = saved.open === id && index !== -1 ? (diagrams[index] ?? diagrams[index - 1]) : undefined
  return { saved: { ...saved, diagrams, systems, open: openNext?.id ?? saved.open }, openNext }
}

/** The view to reopen a diagram with. One that was never moved is left out, so the canvas fits the diagram instead. */
export function viewToShow(diagram: StoredDiagram): Viewport | null {
  const { x, y, zoom } = diagram.viewport
  return x === DEFAULT_VIEWPORT.x && y === DEFAULT_VIEWPORT.y && zoom === DEFAULT_VIEWPORT.zoom ? null : diagram.viewport
}

/** What is on screen, ready to be kept. A view that was never set is the default one. */
export function storedDiagram(
  model: Model,
  viewport: Viewport | null,
  identity: { id: string; name: string; systemId?: SystemId; parent?: DiagramParent | null },
  savedAt = Date.now(),
): StoredDiagram {
  return { id: identity.id, name: identity.name, model, viewport: viewport ?? DEFAULT_VIEWPORT, savedAt, systemId: identity.systemId ?? '', parent: identity.parent ?? null }
}

/**
 * A new system with one root diagram named after it: the only way a diagram comes into being with
 * no parent (the change, systems). Its id and the root's are fresh, so a second system never takes
 * the first one's place.
 */
export function newSystem(saved: Saved, packs: Model['packs'], name?: string): { saved: Saved; system: SystemRecord; diagram: StoredDiagram } {
  const systemId = newDiagramId()
  const diagramId = newDiagramId()
  const now = Date.now()
  const system: SystemRecord = {
    id: systemId,
    name: uniqueNameInSystem(name?.trim() || UNTITLED_SYSTEM, Object.values(saved.systems).map((one) => one.name)),
    rootDiagramId: diagramId,
    createdAt: new Date(now).toISOString(),
    updatedAt: new Date(now).toISOString(),
  }
  // The top diagram says what it is: the system's own name, with room in it for the drawing.
  const diagram = storedDiagram({ ...emptyModel(), packs }, DEFAULT_VIEWPORT, { id: diagramId, name: `${system.name} overview`, systemId }, now)
  return { saved: upsertDiagram({ ...saved, systems: { ...saved.systems, [systemId]: system } }, diagram), system, diagram }
}

/** The systems any of these diagrams belong to, in the order they are kept. A system none of them holds is not carried. */
export function systemsCovering(diagrams: readonly StoredDiagram[], systems: readonly SystemRecord[]): SystemRecord[] {
  return systems.filter((system) => diagrams.some((diagram) => diagram.systemId === system.id))
}

/**
 * Rebases an exported slice of diagrams and its covering systems onto a self-contained root when
 * the slice begins at a nested child diagram, so sharing or exporting a subtree imports as a
 * valid tree. It is a reconstruction, not a patch of the first diagram: the main diagram is the
 * root, its existing containment is kept, and each incoming named view hangs from the block that
 * declares it, in the main diagram's system. The result is a tree by construction: one root, every
 * parent kept, every block with one inside, and unique names within the system.
 */
export function rebasedBundle(
  diagrams: readonly StoredDiagram[],
  systems: readonly SystemRecord[],
  /** The whole save the slice comes from, so a view declared outside the slice is still known. */
  context: readonly StoredDiagram[] = diagrams,
): { diagrams: StoredDiagram[]; systems: SystemRecord[] } {
  const [main] = diagrams
  if (!main) return { diagrams: [...diagrams], systems: [...systems] }

  // The tree being rebuilt: the main diagram at the root, and every other diagram where it stands now.
  const parentOf = new Map<string, DiagramParent | null>(diagrams.map((diagram) => [diagram.id, diagram.parent]))
  parentOf.set(main.id, null)

  // 1 and 2 together: containment is closed first, and only then is one view attached, so a view
  // that is also a deeper descendant can never be re-parented before its own parent is kept.
  const kept = new Set<string>([main.id])
  const ownerOf = (id: string): { diagram: StoredDiagram; block: string } | undefined => {
    for (const diagram of diagrams) {
      if (!kept.has(diagram.id)) continue
      for (const node of diagram.model.nodes) if (node.views?.some((view) => view.diagram === id)) return { diagram, block: node.id }
    }
    return undefined
  }
  // Whether `child` stands beneath `ancestor` in the tree as it is being rebuilt, not as it was kept.
  const beneath = (child: string, ancestor: string): boolean => {
    const seen = new Set<string>()
    let at: string | null = child
    while (at !== null && !seen.has(at)) {
      if (at === ancestor) return true
      seen.add(at)
      at = parentOf.get(at)?.diagramId ?? null
    }
    return false
  }
  let changed = true
  while (changed) {
    changed = false
    // Containment: whatever hangs beneath something kept, with the main diagram's own parent edge cut.
    for (const diagram of diagrams) {
      if (kept.has(diagram.id)) continue
      const parent = diagram.parent
      if (parent !== null && kept.has(parent.diagramId)) {
        kept.add(diagram.id)
        changed = true
      }
    }
    if (changed) continue
    // One view, from the block that declares it, then containment again: the owner is read from the
    // original system context, so traversal order cannot change where a view lands.
    for (const diagram of diagrams) {
      if (kept.has(diagram.id)) continue
      const owner = ownerOf(diagram.id)
      // A view that would become its own ancestor cannot stand in the tree.
      if (owner === undefined || beneath(owner.diagram.id, diagram.id)) continue
      parentOf.set(diagram.id, { diagramId: owner.diagram.id, blockId: owner.block })
      kept.add(diagram.id)
      changed = true
      break
    }
  }

  // Every diagram was followed for a reason. One that still stands nowhere cannot be carried, and a
  // share that quietly loses it is worse than one that says it cannot: the bundle is refused, never reduced.
  const lost = diagrams.filter((diagram) => !kept.has(diagram.id))
  if (lost.length > 0) throw new Error(`The diagrams could not be gathered into one tree: ${lost.map((diagram) => `"${diagram.name}"`).join(', ')}`)

  // One system: the main diagram's. Every member is assigned it directly, so no array order can
  // leave a deep descendant in a system its root is not in.
  const keptDiagrams = diagrams.filter((diagram) => kept.has(diagram.id))
  const placed = keptDiagrams.map((diagram) => {
    const parent = parentOf.get(diagram.id) ?? null
    return parent === diagram.parent && diagram.systemId === main.systemId ? diagram : { ...diagram, parent, systemId: main.systemId }
  })

  // A view may be declared only by a diagram this slice does not carry. Kept here by containment, it
  // would read as an ordinary hang - the inside when it is alone, or one claim too many beside it -
  // so the block it hangs from names it too, with the label the original gave it.
  const declared = (id: string): { label: string } | undefined => {
    for (const diagram of context) {
      for (const node of diagram.model.nodes) {
        const view = node.views?.find((one) => one.diagram === id)
        if (view !== undefined) return { label: view.label }
      }
    }
    return undefined
  }
  const addedViews = new Map<string, { label: string; diagram: string }[]>()
  // A view some retained block already names keeps that owner: recovery is only for one whose owner is outside.
  const alreadyViewed = viewedDiagramIds(placed)
  for (const diagram of placed) {
    const parent = diagram.parent
    if (parent === null) continue
    const holder = placed.find((one) => one.id === parent.diagramId)
    const block = holder?.model.nodes.find((one) => one.id === parent.blockId)
    if (block === undefined || block.opens === diagram.id || block.views?.some((view) => view.diagram === diagram.id)) continue
    if (alreadyViewed.has(diagram.id)) continue
    const from = declared(diagram.id)
    if (from === undefined) continue
    const key = `${parent.diagramId}:${parent.blockId}`
    addedViews.set(key, [...(addedViews.get(key) ?? []), { label: from.label, diagram: diagram.id }])
  }
  const declaredHere = placed.map((diagram) => {
    let model = diagram.model
    for (const node of model.nodes) {
      const add = addedViews.get(`${diagram.id}:${node.id}`)
      if (add === undefined) continue
      model = { ...model, nodes: model.nodes.map((one) => (one.id === node.id ? { ...one, views: [...(one.views ?? []), ...add] } : one)) }
    }
    return model === diagram.model ? diagram : { ...diagram, model }
  })

  // A block that receives a view may now hold two hangs and name neither: the inside is named, so rule 5 can tell them apart.
  const viewed = viewedDiagramIds(declaredHere)
  const withOpens = declaredHere.map((diagram) => {
    let model = diagram.model
    for (const node of model.nodes) {
      const hangs = declaredHere.filter((one) => one.parent?.diagramId === diagram.id && one.parent.blockId === node.id)
      if (hangs.length <= 1) continue
      const inside = hangs.find((one) => !viewed.has(one.id))
      if (inside === undefined || node.opens === inside.id) continue
      model = { ...model, nodes: model.nodes.map((one) => (one.id === node.id ? { ...one, opens: inside.id } : one)) }
    }
    return model === diagram.model ? diagram : { ...diagram, model }
  })

  // Two systems that named the same diagram can meet here: the second keeps a name that stands alone.
  const taken = new Map<string, string[]>()
  const named = withOpens.map((diagram) => {
    const names = taken.get(diagram.systemId) ?? []
    const name = names.includes(diagram.name.toLowerCase()) ? uniqueNameInSystem(diagram.name, names) : diagram.name
    taken.set(diagram.systemId, [...names, name.toLowerCase()])
    return name === diagram.name ? diagram : { ...diagram, name }
  })

  const record = systems.find((system) => system.id === main.systemId)
  const nextSystems: SystemRecord[] =
    main.systemId === ''
      ? []
      : [
          {
            ...(record ?? { id: main.systemId, name: main.name, rootDiagramId: main.id, createdAt: '', updatedAt: '' }),
            rootDiagramId: main.id,
            ...(record?.lastOpenedDiagramId !== undefined && kept.has(record.lastOpenedDiagramId) ? {} : { lastOpenedDiagramId: main.id }),
          },
        ]
  const candidate: Saved = { version: 3, open: null, prefs: {}, diagrams: named, systems: Object.fromEntries(nextSystems.map((system) => [system.id, system])) }
  const problems = treeProblems(candidate)
  if (problems.length === 0) return { diagrams: named, systems: nextSystems }
  // What was reconstructed is checked before it is handed on: an export that does not stand is refused,
  // never cut down or written over a complete file.
  throw new Error(`The exported diagrams do not make one tree: ${problems.map((problem) => problem.detail).join(' ')}`)
}

/** The name asked for, with " (2)", " (3)" and so on added until no other diagram has it. */
export function uniqueDiagramName(saved: Saved, wanted: string, exceptId?: string): string {
  const name = wanted.trim() || UNTITLED_DIAGRAM
  const taken = new Set(saved.diagrams.filter((diagram) => diagram.id !== exceptId).map((diagram) => diagram.name.toLowerCase()))
  if (!taken.has(name.toLowerCase())) return name

  const base = baseNameOf(name)
  for (let n = 2; ; n++) {
    const candidate = `${base} (${n})`
    if (!taken.has(candidate.toLowerCase())) return candidate
  }
}

/** The name without a " (2)" that was added to tell copies apart. */
function baseNameOf(name: string): string {
  return name.replace(/ \(\d+\)$/, '')
}

/** The name a child diagram starts with: "<block>, inside". A block with no name yet is "Untitled block". */
export function insideName(blockName: string): string {
  const name = blockName.trim()
  return `${name === '' ? 'Untitled block' : name}, inside`
}

/** The system named, its root and every diagram beneath it, taken away together. Nothing when the system is not kept. */
export function withoutSystem(saved: Saved, systemId: string): { saved: Saved; removed: StoredDiagram[]; system: SystemRecord } | null {
  const system = saved.systems[systemId]
  if (system === undefined) return null
  const going = new Set([system.rootDiagramId, ...descendantIds(system.rootDiagramId, saved.diagrams)])
  const removed = saved.diagrams.filter((diagram) => going.has(diagram.id))
  return {
    saved: {
      ...saved,
      diagrams: saved.diagrams.filter((diagram) => !going.has(diagram.id)),
      systems: Object.fromEntries(Object.entries(saved.systems).filter(([id]) => id !== systemId)),
    },
    removed,
    system,
  }
}

/**
 * The system named copied whole, under new ids: the system and each of its diagrams, with every place in the tree
 * re-pointed inside the copy. The copy is named after the original with " (2)", and its top after the copy.
 * Nothing when the system is not kept.
 */
export function systemCopy(saved: Saved, systemId: string): { saved: Saved; system: SystemRecord; diagrams: StoredDiagram[] } | null {
  const system = saved.systems[systemId]
  if (system === undefined) return null
  const own = [system.rootDiagramId, ...descendantIds(system.rootDiagramId, saved.diagrams)]
  const diagrams = saved.diagrams.filter((diagram) => own.includes(diagram.id))
  const ids = new Map<string, string>(own.map((id) => [id, newDiagramId()]))
  const copiedSystemId = newDiagramId()
  ids.set(systemId, copiedSystemId)
  const name = uniqueNameInSystem(system.name, Object.values(saved.systems).map((one) => one.name))
  const now = new Date().toISOString()
  const copiedSystem: SystemRecord = { id: copiedSystemId, name, rootDiagramId: ids.get(system.rootDiagramId)!, createdAt: now, updatedAt: now }
  const copied = reidentified(diagrams, ids).map((diagram) => ({ ...diagram, systemId: copiedSystemId, ...(diagram.parent === null ? { name: `${name} overview` } : {}) }))
  return {
    saved: {
      ...saved,
      systems: { ...saved.systems, [copiedSystemId]: copiedSystem },
      diagrams: [...saved.diagrams, ...copied],
    },
    system: copiedSystem,
    diagrams: copied,
  }
}

/** The diagram named and every diagram beneath it, each once. The one named comes first. */
export function linkedDiagrams(saved: Saved, id: string): StoredDiagram[] {
  const found: StoredDiagram[] = []
  const seen = new Set<string>()
  const queue = [id]
  for (const next of queue) {
    if (seen.has(next)) continue
    seen.add(next)
    const diagram = saved.diagrams.find((own) => own.id === next)
    // One that is named but not kept here is not listed, and does not stop the rest being.
    if (!diagram) continue
    found.push(diagram)
    // The diagrams beneath it are the ones that hang from its blocks (the change, systems).
    queue.push(...childrenOf(next, saved.diagrams).map((child) => child.id))
    // A block's named views may hang in another branch, or from no block at all: follow what it
    // declares too, so the share carries them and everything beneath them (roadmap #199).
    for (const node of diagram.model.nodes) {
      for (const view of node.views ?? []) queue.push(view.diagram)
    }
  }
  return found
}

/** Takes away, from every other diagram, links and flow marks pointing at the diagram named. `lost` is how many blocks opened it. */
export function unlinked(saved: Saved, id: string): { saved: Saved; lost: number } {
  let lost = 0
  let changed = false
  const diagrams = saved.diagrams.map((diagram) => {
    if (diagram.id === id) return diagram
    const opensLost = diagram.model.nodes.filter((node) => node.opens === id).length
    let model = diagram.model
    if (opensLost > 0) {
      lost += opensLost
      model = {
        ...model,
        nodes: model.nodes.map((node) => {
          if (node.opens !== id) return node
          const { opens: _gone, ...rest } = node
          return rest
        }),
      }
    }
    // A named view of the diagram removed says nothing any more, wherever it was named (roadmap #199).
    const hasViewsLost = diagram.model.nodes.some((node) => node.views?.some((view) => view.diagram === id))
    if (hasViewsLost) {
      model = {
        ...model,
        nodes: model.nodes.map((node) => {
          if (node.views === undefined || !node.views.some((view) => view.diagram === id)) return node
          const kept = node.views.filter((view) => view.diagram !== id)
          if (kept.length === 0) {
            const { views: _gone, ...rest } = node
            return rest
          }
          return { ...node, views: kept }
        }),
      }
    }
    model = dropDiagramSteps(model, id)
    if (model === diagram.model) return diagram
    changed = true
    return { ...diagram, model }
  })
  return !changed ? { saved, lost } : { saved: { ...saved, diagrams }, lost }
}

/** The same diagrams under new ids, with every link and cross-diagram step updated to its new id. */
export function reidentified(diagrams: readonly StoredDiagram[], ids: ReadonlyMap<string, string>): StoredDiagram[] {
  const repointStep = (step: Step): Step => {
    const diagram = step.diagram !== undefined ? (ids.get(step.diagram) ?? step.diagram) : undefined
    const parallel = step.parallel?.map(repointStep)
    if (diagram === step.diagram && parallel === step.parallel) return step
    return { ...step, ...(diagram === undefined ? {} : { diagram }), ...(parallel ? { parallel } : {}) }
  }
  return diagrams.map((diagram) => ({
    ...diagram,
    id: ids.get(diagram.id) ?? diagram.id,
    // The place in its system travels with the new ids as well (the change, systems).
    ...(diagram.parent === null ? {} : { parent: { diagramId: ids.get(diagram.parent.diagramId) ?? diagram.parent.diagramId, blockId: diagram.parent.blockId } }),
    model: {
      ...diagram.model,
      nodes: diagram.model.nodes.map((node) => {
        let next = node
        if (next.opens !== undefined) next = { ...next, opens: ids.get(next.opens) ?? next.opens }
        if (next.views !== undefined) next = { ...next, views: next.views.map((view) => ({ ...view, diagram: ids.get(view.diagram) ?? view.diagram })) }
        if (isRef(next.standIn)) next = { ...next, standIn: { diagram: ids.get(next.standIn.diagram) ?? next.standIn.diagram, block: next.standIn.block } }
        return next
      }),
      ...(diagram.model.flows
        ? { flows: diagram.model.flows.map((flow) => ({ ...flow, steps: flow.steps.map(repointStep) })) }
        : {}),
      // The overview's journeys name the diagrams that record them, so they travel to the new ids
      // with the rest of the cross-diagram references (roadmap #206).
      ...(diagram.model.overview?.journeys
        ? {
            overview: {
              ...diagram.model.overview,
              journeys: diagram.model.overview.journeys.map((journey) => {
                const recorded = ids.get(journey.diagram) ?? journey.diagram
                return recorded === journey.diagram ? journey : { ...journey, diagram: recorded }
              }),
            },
          }
        : {}),
    },
  }))
}
