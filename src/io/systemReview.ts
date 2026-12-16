import { questionKey } from '../rules/engine.ts'
import type { Question } from '../rules/engine.ts'
import { packsOfModel } from '../packs/registry.ts'
import { openQuestions, topOf } from './systemMap.ts'
import { childrenOf } from './systems.ts'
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
  /** The way the review tab counts: one for each block or connection asked about. */
  count: number
}

/** The questions of the system the diagram on show belongs to, grouped and added up. */
export type SystemReview = {
  /** The children of the diagram on show that ask something of their own, in the order their blocks sit. These pointing links are derived, never counted. */
  children: ChildQuestionLink[]
  /** One group per diagram with questions, in tree order. Diagrams asking nothing are left out. */
  diagrams: DiagramReview[]
  /** What the review counts across the whole system. */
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
  const empty: SystemReview = { children: [], diagrams: [], total: 0, own, subtree }
  if (focusId === null || !diagrams.some((diagram) => diagram.id === focusId)) return empty
  const byId = new Map(diagrams.map((diagram) => [diagram.id, diagram]))
  const top = topOf(diagrams, focusId)
  const groups: DiagramReview[] = []
  const pathNames: string[] = []
  let total = 0
  // A circle that cannot happen in a kept tree is cut where it stands, so the walk never runs around.
  const seen = new Set<string>()
  const walk = (id: string): number => {
    if (seen.has(id)) return 0
    seen.add(id)
    const diagram = byId.get(id)
    if (!diagram) return 0
    const questions = askedOf(diagram, id === liveId)
    const count = questions.reduce((sum, question) => sum + question.findings.length, 0)
    own.set(id, count)
    if (count > 0) groups.push({ diagramId: id, name: diagram.name, path: [...pathNames], questions, count })
    total += count
    pathNames.push(diagram.name)
    let below = 0
    for (const child of childrenOf(id, diagrams)) below += walk(child.id)
    pathNames.pop()
    const whole = count + below
    subtree.set(id, whole)
    return whole
  }
  walk(top)
  return { children: childQuestionLinks(diagrams, focusId, liveId), diagrams: groups, total, own, subtree }
}

/** What one diagram asks: what the rules raise with the put-aside left out, and the answered ones left out here, the way the review tab leaves them out. */
function askedOf(diagram: StoredDiagram, live: boolean): Question[] {
  const answered = new Set((diagram.model.comments ?? []).map((comment) => comment.target))
  return openQuestions(diagram.model, packsOfModel(diagram.model), live ? undefined : `${diagram.id}@${diagram.savedAt}`).filter(
    (question) => !answered.has(questionKey(question)),
  )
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
      count: askedOf(child, child.id === liveId).reduce((sum, question) => sum + question.findings.length, 0),
    }))
    .filter((link) => link.count > 0)
}

/**
 * What a question is known by in the whole-system review: the diagram it is asked in, and then what
 * it asks. Two diagrams keep their blocks named alike, so the question key alone would name them
 * the same card; the diagram in front keeps them apart.
 */
export function reviewQuestionKey(diagramId: string, question: Question): string {
  return `${diagramId}::${questionKey(question)}`
}
