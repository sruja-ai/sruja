import { sumReviewCounts, type ReviewCounts } from './reviewCounts.ts'
import { presentationKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { packsOfModel } from '../packs/appRegistry.ts'
import { reviewOf, topOf } from './systemMap.ts'
import { childrenOf, hangOfBlock } from './systems.ts'
import type { StoredDiagram } from './storage.ts'

/*
 * The whole-system review (the systems change, phase 5A): the questions of the system on show,
 * added up through its tree and grouped diagram by diagram, so a reviewer can see every open
 * question of a system in one place and jump to the diagram each is asked in. Nothing is written:
 * the questions stay attached to their own diagram, and each diagram keeps its own packs, its own
 * dismissals and its own answers. The tree is read from the parents the same way the map reads it,
 * so the two can never disagree about order or membership.
 */

/** One diagram's questions as the whole-system review shows them. */
export type DiagramReview = {
  diagramId: string
  name: string
  /** The diagrams this one hangs from, by name, outermost first. Empty for the root. */
  path: string[]
  /** What this diagram asks that is neither put aside nor answered, as the engine orders it. */
  questions: Question[]
  /** The way the review tab counts: one per grouped card. */
  count: number
  /** What a block or connection of this diagram is called, the way a card here says it. */
  nameOf: (targetId: string) => string
}

/** The questions of the system the diagram on show belongs to, grouped and added up. */
export type SystemReview = {
  /** The children of the diagram on show that ask something of their own, in the order their blocks sit. These pointing links are derived, never counted. */
  children: ChildQuestionLink[]
  /** One group per diagram with questions, in tree order. Diagrams asking nothing are left out. */
  diagrams: DiagramReview[]
  /** What the review counts across the whole system. */
  counts: ReviewCounts
  total: number
  /** What one diagram asks, on its own. */
  own: ReadonlyMap<string, number>
  /** What one diagram asks with everything beneath it. */
  subtree: ReadonlyMap<string, number>
}

/**
 * The whole-system review of the diagram `focusId` belongs to. The diagrams come in as kept, with
 * `diagramsWithLive` having put the model on screen in its place; `liveId` names that one, so it is
 * asked on its edits and not on its last save. A diagram that is not kept, or no diagram on show,
 * asks nothing.
 */
export function systemReviewOf(diagrams: readonly StoredDiagram[], focusId: string | null, liveId?: string): SystemReview {
  const own = new Map<string, number>()
  const subtree = new Map<string, number>()
  const empty: SystemReview = { children: [], diagrams: [], total: 0, counts: sumReviewCounts([]), own, subtree }
  if (focusId === null || !diagrams.some((diagram) => diagram.id === focusId)) return empty
  const byId = new Map(diagrams.map((diagram) => [diagram.id, diagram]))
  const top = topOf(diagrams, focusId)
  const groups: DiagramReview[] = []
  const pathNames: string[] = []
  const parts: ReviewCounts[] = []
  // A circle that cannot happen in a kept tree is cut where it stands, so the walk never runs around.
  const seen = new Set<string>()
  const walk = (id: string): number => {
    if (seen.has(id)) return 0
    seen.add(id)
    const diagram = byId.get(id)
    if (!diagram) return 0
    const { open: questions, counts } = askedOf(diagram, id === liveId)
    const count = counts.questions
    own.set(id, count)
    // A question of several things names each one: the block, or the connection by its two ends.
    const nameOf = (targetId: string): string => {
      const edge = diagram.model.edges.find((candidate) => candidate.id === targetId)
      if (edge !== undefined) {
        const end = (id: string) => diagram.model.nodes.find((one) => one.id === id)?.name ?? id
        return `${end(edge.from)} → ${end(edge.to)}`
      }
      return diagram.model.nodes.find((one) => one.id === targetId)?.name ?? targetId
    }
    if (count > 0) groups.push({ diagramId: id, name: diagram.name, path: [...pathNames], questions, count, nameOf })
    parts.push(counts)
    pathNames.push(diagram.name)
    let below = 0
    for (const child of childrenOf(id, diagrams)) {
      const childCount = walk(child.id)
      // Named views are system members but do not describe containment.
      if (typeof hangOfBlock(id, child.parent!.blockId, child.id, diagrams) !== 'object') below += childCount
    }
    pathNames.pop()
    const whole = count + below
    subtree.set(id, whole)
    return whole
  }
  walk(top)
  const counts = sumReviewCounts(parts)
  return { children: childQuestionLinks(diagrams, focusId, liveId), diagrams: groups, counts, total: counts.questions, own, subtree }
}

/** What one diagram asks: what the rules raise with the put-aside and the answered left out, the way the review counts them. */
function askedOf(diagram: StoredDiagram, live: boolean) {
  return reviewOf(diagram.model, packsOfModel(diagram.model), live ? undefined : `${diagram.id}@${diagram.savedAt}`)
}

/** A child of the diagram on show that has questions of its own: what the local review's link to it says. */
export type ChildQuestionLink = {
  diagramId: string
  /** The block of the parent's that opens this diagram. */
  blockId: string
  name: string
  /** What the child asks on its own — not what its own children ask. */
  count: number
}

/**
 * The direct children of the diagram on show that have questions, in the order their blocks sit on
 * the canvas. These links are derived, not asked by any rule: they never count towards a diagram's
 * questions, the totals, the dismissal records or the review statistics, or a child's questions
 * would be counted twice — once here, once in the child's own group.
 */
export function childQuestionLinks(diagrams: readonly StoredDiagram[], focusId: string, liveId?: string): ChildQuestionLink[] {
  if (!diagrams.some((diagram) => diagram.id === focusId)) return []
  return childrenOf(focusId, diagrams)
    .map((child) => ({
      diagramId: child.id,
      blockId: child.parent!.blockId,
      name: child.name,
      count: askedOf(child, child.id === liveId).counts.questions,
    }))
    .filter((link) => link.count > 0)
}

/**
 * What a question is known by in the whole-system review: the diagram it is asked in, and then the
 * card itself, as it came out and with the words it adds. Two diagrams keep their blocks named
 * alike, so the question key alone would name them the same row; the diagram in front keeps them
 * apart, and the card key keeps two certainties of one question from sharing a row.
 */
export function reviewQuestionKey(diagramId: string, question: Question): string {
  return `${diagramId}::${presentationKey(question)}`
}
