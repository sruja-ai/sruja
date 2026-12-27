import type { Saved, Stop, StoredDiagram } from './storage.ts'

/*
 * The tree of one system (the systems change). A system holds one diagram with no parent — its root — and every
 * other diagram in it is the inside of exactly one block of exactly one other diagram in the same system. The seven
 * rules below are what that means, checked in one place, so a broken tree is never kept.
 */

/** The seven rules, numbered as the systems change lists them. */
export type TreeRule = 1 | 2 | 3 | 4 | 5 | 6 | 7

/** One way a tree is broken: which rule, which diagrams, and what was found. */
export interface TreeProblem {
  rule: TreeRule
  /** The diagrams the problem is about, in the order they are kept. */
  ids: string[]
  detail: string
}

/** Every rule the tree breaks, in rule order. An empty list is a tree that stands. */
export function treeProblems(saved: Saved): TreeProblem[] {
  const problems: TreeProblem[] = []
  const byId = new Map(saved.diagrams.map((diagram) => [diagram.id, diagram]))

  // Rule 1: every diagram names a system that is kept. A diagram that names none yet (a save from between the
  // changes) is not a broken tree; one that names a system that is not there is.
  for (const diagram of saved.diagrams) {
    if (diagram.systemId !== '' && saved.systems[diagram.systemId] === undefined) {
      problems.push({ rule: 1, ids: [diagram.id], detail: `The diagram "${diagram.name}" names the system "${diagram.systemId}", which is not kept.` })
    }
  }

  // Rule 2: each system has exactly one diagram with no parent, and it is the one the system calls its root.
  for (const system of Object.values(saved.systems)) {
    const roots = saved.diagrams.filter((diagram) => diagram.systemId === system.id && diagram.parent === null)
    if (roots.length === 0) {
      problems.push({ rule: 2, ids: [system.id], detail: `The system "${system.name}" holds no diagram of its own, so it has no root.` })
    } else if (roots.length > 1) {
      problems.push({ rule: 2, ids: roots.map((diagram) => diagram.id), detail: `The system "${system.name}" has ${roots.length} diagrams with no parent, and a system has one root.` })
    } else if (roots[0]!.id !== system.rootDiagramId) {
      problems.push({ rule: 2, ids: [roots[0]!.id], detail: `The root of "${system.name}" is "${system.rootDiagramId}" on record, but the diagram with no parent is "${roots[0]!.id}".` })
    }
  }

  // Rule 3: a child's parent diagram is kept, in the same system.
  // Rule 4: the block a child hangs from is one of that parent's blocks.
  const blocksOf = (diagram: StoredDiagram): Set<string> => new Set(diagram.model.nodes.map((node) => node.id))
  for (const diagram of saved.diagrams) {
    if (diagram.parent === null) continue
    const parent = byId.get(diagram.parent.diagramId)
    if (parent === undefined || parent.systemId !== diagram.systemId) {
      problems.push({
        rule: 3,
        ids: [diagram.id],
        detail:
          parent === undefined
            ? `The diagram "${diagram.name}" is the inside of "${diagram.parent.diagramId}", which is not kept.`
            : `The diagram "${diagram.name}" hangs from "${parent.name}", which belongs to another system.`,
      })
      continue
    }
    if (!blocksOf(parent).has(diagram.parent.blockId)) {
      problems.push({ rule: 4, ids: [diagram.id], detail: `The diagram "${diagram.name}" hangs from a block "${diagram.parent.blockId}" that "${parent.name}" does not have.` })
    }
  }

  // Rule 5: a block has one inside. Beside the inside, diagrams may hang from the same block as named
  // views (roadmap #199): every hang that neither the block's opens names nor anybody's views name is a
  // claim on being the inside, and two of those cannot be told apart.
  const hangs = new Map<string, Map<string, string[]>>()
  for (const diagram of saved.diagrams) {
    if (diagram.parent === null) continue
    const byBlock = hangs.get(diagram.parent.diagramId) ?? new Map<string, string[]>()
    byBlock.set(diagram.parent.blockId, [...(byBlock.get(diagram.parent.blockId) ?? []), diagram.id])
    hangs.set(diagram.parent.diagramId, byBlock)
  }
  const viewed = viewedDiagramIds(saved.diagrams)
  for (const [parentDiagramId, byBlock] of hangs) {
    const parent = saved.diagrams.find((diagram) => diagram.id === parentDiagramId)
    for (const [blockId, ids] of byBlock) {
      if (ids.length <= 1) continue
      // The inside is the diagram the block's opens names, when that is one of these.
      const opens = parent?.model.nodes.find((node) => node.id === blockId)?.opens
      const inside = opens !== undefined && ids.includes(opens) ? opens : undefined
      const claims = ids.filter((id) => id !== inside && !viewed.has(id))
      if (claims.length > 0) {
        problems.push({
          rule: 5,
          ids: claims,
          detail:
            claims.length === 1
              ? `The diagram "${claims[0]}" hangs from block "${blockId}" beside another, and nothing says it is the inside or one of its views.`
              : `${claims.length} diagrams hang from block "${blockId}", and a block has one inside; only the one its opens names, and named views, may hang beside it.`,
        })
      }
    }
  }

  // Rule 6: following parents from any diagram reaches the root in fewer steps than the system has diagrams.
  const inSystem = new Map<string, number>()
  for (const diagram of saved.diagrams) inSystem.set(diagram.systemId, (inSystem.get(diagram.systemId) ?? 0) + 1)
  const toldOf = new Set<string>()
  for (const diagram of saved.diagrams) {
    if (toldOf.has(diagram.id)) continue
    const walked = new Set<string>([diagram.id])
    let current = diagram
    let steps = 0
    const cap = inSystem.get(diagram.systemId) ?? 0
    while (current.parent !== null) {
      const next = byId.get(current.parent.diagramId)
      if (next === undefined || next.systemId !== diagram.systemId) break
      if (walked.has(next.id) || steps >= cap) {
        problems.push({ rule: 6, ids: [...walked], detail: `Following the parents of "${diagram.name}" goes round in a circle, and never reaches the root.` })
        for (const id of walked) toldOf.add(id)
        break
      }
      walked.add(next.id)
      current = next
      steps++
    }
  }

  // Rule 7: within a system, no two diagrams share a name, whatever the case.
  const names = new Map<string, string[]>()
  for (const diagram of saved.diagrams) {
    const key = `${diagram.systemId} ${diagram.name.toLowerCase()}`
    names.set(key, [...(names.get(key) ?? []), diagram.id])
  }
  for (const ids of names.values()) {
    if (ids.length > 1) {
      problems.push({ rule: 7, ids, detail: `${ids.length} diagrams of one system share a name, and the map tells diagrams apart by name.` })
    }
  }

  return problems
}

/** Where a block stands on the canvas, when the diagram says. A block with no place stands last. */
const positionOf = (parent: StoredDiagram | undefined, blockId: string): { x: number; y: number } => {
  const place = parent?.model.layout[blockId]
  return place === undefined ? { x: Number.MAX_SAFE_INTEGER, y: Number.MAX_SAFE_INTEGER } : { x: place.x, y: place.y }
}

/** The children of a diagram, in the order of the blocks they hang from: top to bottom, then left to right. */
export function childrenOf(diagramId: string, diagrams: readonly StoredDiagram[]): StoredDiagram[] {
  const parent = diagrams.find((diagram) => diagram.id === diagramId)
  return diagrams
    .filter((diagram) => diagram.parent?.diagramId === diagramId)
    .sort((one, other) => {
      const a = positionOf(parent, one.parent!.blockId)
      const b = positionOf(parent, other.parent!.blockId)
      return a.y - b.y || a.x - b.x
    })
}

/** Every diagram hanging from a block: its inside, and any named views beside it (roadmap #199). */
export function childrenOfBlock(diagramId: string, blockId: string, diagrams: readonly StoredDiagram[]): StoredDiagram[] {
  return diagrams.filter((diagram) => diagram.parent?.diagramId === diagramId && diagram.parent.blockId === blockId)
}

/** The named views of a block, as kept here: the diagrams it declares in `views`, each that is not its
    inside, in the order it named them (roadmap #199). A view may hang from another block, or from none;
    it is still this block's view, so the tree's parent link is not what decides whose view it is. */
export function viewsOfBlock(diagramId: string, blockId: string, diagrams: readonly StoredDiagram[]): StoredDiagram[] {
  const inside = childOfBlock(diagramId, blockId, diagrams)
  const named = diagrams.find((diagram) => diagram.id === diagramId)?.model.nodes.find((node) => node.id === blockId)?.views ?? []
  const found: StoredDiagram[] = []
  for (const view of named) {
    if (view.diagram === inside?.id) continue
    const kept = diagrams.find((diagram) => diagram.id === view.diagram)
    if (kept !== undefined && !found.some((one) => one.id === kept.id)) found.push(kept)
  }
  return found
}

/** How a block accounts for one diagram hanging in its diagram: as its inside, as one of its named
    views (with the label), or not at all (roadmap #199). The inside is decided first, so a diagram
    named both by `opens` and by `views` is the inside and keeps its depth and its questions. A view
    declared by another block, or in another diagram, is still a view beside this one: the tree's
    parent link does not make it a level inside. */
export function hangOfBlock(diagramId: string, blockId: string, childId: string, diagrams: readonly StoredDiagram[]): 'inside' | { view: string } | undefined {
  if (childOfBlock(diagramId, blockId, diagrams)?.id === childId) return 'inside'
  const own = viewLabelOf(diagrams.find((diagram) => diagram.id === diagramId), blockId, childId)
  if (own !== undefined) return { view: own }
  for (const diagram of diagrams) {
    for (const node of diagram.model.nodes) {
      const label = node.views?.find((view) => view.diagram === childId)?.label
      if (label !== undefined) return { view: label }
    }
  }
  return undefined
}

/** The label a block gave one of its named views, when it named it (roadmap #199). */
export function viewLabelOf(diagram: StoredDiagram | undefined, blockId: string, viewId: string): string | undefined {
  return diagram?.model.nodes.find((node) => node.id === blockId)?.views?.find((view) => view.diagram === viewId)?.label
}

/** Every diagram any block names as a view, whatever diagram the block is drawn in (roadmap #199). */
export function viewedDiagramIds(diagrams: readonly StoredDiagram[]): Set<string> {
  const viewed = new Set<string>()
  for (const diagram of diagrams) {
    for (const node of diagram.model.nodes) {
      for (const view of node.views ?? []) viewed.add(view.diagram)
    }
  }
  return viewed
}

/** The diagram a block is the inside of, when there is one. Views may hang beside it (roadmap #199):
    the one the block's opens names is the inside. Where opens says nothing that hangs here, the
    inside is a hang nobody names as a view — the only one, as every file before views had it; among
    several, the first in the file's order; where every hang is a view, there is no inside. */
export function childOfBlock(diagramId: string, blockId: string, diagrams: readonly StoredDiagram[]): StoredDiagram | undefined {
  const hanging = childrenOfBlock(diagramId, blockId, diagrams)
  if (hanging.length === 0) return undefined
  const opens = diagrams.find((diagram) => diagram.id === diagramId)?.model.nodes.find((node) => node.id === blockId)?.opens
  if (opens !== undefined) {
    const inside = hanging.find((diagram) => diagram.id === opens)
    if (inside !== undefined) return inside
  }
  const viewed = viewedDiagramIds(diagrams)
  return hanging.find((diagram) => !viewed.has(diagram.id))
}

/** The ids of the diagrams that go when these blocks of one diagram are taken: every diagram hanging
    from each block — its inside and its named views — and everything beneath those. The one list the
    ask counts and the removal takes, so a reader is asked about what really goes (roadmap #199). */
export function hangingWithBlocks(diagramId: string, blockIds: readonly string[], diagrams: readonly StoredDiagram[]): string[] {
  const going = new Set<string>()
  for (const blockId of blockIds) {
    for (const child of childrenOfBlock(diagramId, blockId, diagrams)) {
      going.add(child.id)
      for (const beneath of descendantIds(child.id, diagrams)) going.add(beneath)
    }
  }
  return [...going]
}

/** The blocks among `blockIds` that have an inner diagram or named view hanging from them in `diagramId`.
    Shared by every action that removes blocks (delete, cut, ungroup, move, custom block removal, redo). */
export function blocksWithInsides(diagramId: string, blockIds: readonly string[], diagrams: readonly StoredDiagram[]): string[] {
  if (diagramId === '' || blockIds.length === 0) return []
  const seen = new Set<string>()
  const withInside: string[] = []
  for (const blockId of blockIds) {
    if (seen.has(blockId)) continue
    seen.add(blockId)
    if (childrenOfBlock(diagramId, blockId, diagrams).length > 0) withInside.push(blockId)
  }
  return withInside
}

/** The way from the root to a diagram, root first. A diagram that is not kept has no way. */
export function pathOf(diagramId: string, diagrams: readonly StoredDiagram[]): StoredDiagram[] {
  const byId = new Map(diagrams.map((diagram) => [diagram.id, diagram]))
  const way: StoredDiagram[] = []
  let current = byId.get(diagramId)
  let steps = 0
  while (current !== undefined && steps <= diagrams.length) {
    way.unshift(current)
    current = current.parent === null ? undefined : byId.get(current.parent.diagramId)
    steps++
  }
  return way
}

/** The way to a diagram, as stops for the trail: the diagrams above it, root first, the diagram itself left out. Each stop names the block that leads on to the one below it, so the way back down is told by the trail itself. The tree says all of this, whatever way the person arrived. */
export function stopsTo(diagramId: string, diagrams: readonly StoredDiagram[]): Stop[] {
  const way = pathOf(diagramId, diagrams)
  return way.slice(0, -1).map((diagram, at) => ({ diagram: diagram.id, name: diagram.name, block: way[at + 1]?.parent?.blockId ?? null }))
}

/**
 * The way back to a diagram: the visit's own where it still stands and carries a named view, the
 * tree's otherwise. A view may hang from one block and be named by another, so the block that
 * opened it is kept through the steps that follow; an opener that no longer exists falls back to
 * the tree's ancestry (roadmap #199).
 */
export function wayTo(diagramId: string, diagrams: readonly StoredDiagram[], trail: readonly Stop[] = []): Stop[] {
  const byId = new Map(diagrams.map((diagram) => [diagram.id, diagram]))
  // Whether one stop really leads to the next diagram: it hangs there, or the block names it as a view.
  const leadsTo = (stop: Stop, next: string): boolean => {
    if (stop.block === null || !byId.has(stop.diagram) || !byId.has(next)) return false
    const block = byId.get(stop.diagram)?.model.nodes.find((node) => node.id === stop.block)
    if (block === undefined) return false
    const child = byId.get(next)
    if (child?.parent?.diagramId === stop.diagram && child.parent.blockId === stop.block) return true
    return block.views?.some((view) => view.diagram === next) ?? false
  }
  // The first view stop whose whole run to this diagram still stands: the longest chain, so an
  // earlier view's opener is not thrown away by a later one.
  for (let at = 0; at < trail.length; at++) {
    if (trail[at]?.view !== true) continue
    const run = trail.slice(at)
    if (!run.every((stop, index) => leadsTo(stop, run[index + 1]?.diagram ?? diagramId))) continue
    return [...stopsTo(trail[at]!.diagram, diagrams), ...run]
  }
  return stopsTo(diagramId, diagrams)
}

/** Everything beneath a diagram, each subtree told whole before moving on. */
export function descendantIds(diagramId: string, diagrams: readonly StoredDiagram[]): string[] {
  const ids: string[] = []
  const walk = (id: string): void => {
    for (const child of childrenOf(id, diagrams)) {
      ids.push(child.id)
      walk(child.id)
    }
  }
  walk(diagramId)
  return ids
}

/** The name asked for, with " (2)", " (3)" and so on added until no diagram of the system has it, whatever the case. */
export function uniqueNameInSystem(name: string, taken: readonly string[]): string {
  const lowered = new Set(taken.map((one) => one.toLowerCase()))
  if (!lowered.has(name.toLowerCase())) return name
  for (let n = 2; ; n++) {
    const candidate = `${name} (${n})`
    if (!lowered.has(candidate.toLowerCase())) return candidate
  }
}
