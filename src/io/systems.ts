import type { Saved, StoredDiagram } from './storage.ts'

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

  // Rule 1: every diagram names a system that is kept.
  for (const diagram of saved.diagrams) {
    if (saved.systems[diagram.systemId] === undefined) {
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

  // Rule 5: no two diagrams hang from the same block of the same parent.
  const hangs = new Map<string, string[]>()
  for (const diagram of saved.diagrams) {
    if (diagram.parent === null) continue
    const key = `${diagram.parent.diagramId} ${diagram.parent.blockId}`
    hangs.set(key, [...(hangs.get(key) ?? []), diagram.id])
  }
  for (const ids of hangs.values()) {
    if (ids.length > 1) {
      problems.push({ rule: 5, ids, detail: `${ids.length} diagrams are the inside of the same block, and a block has one inside.` })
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
