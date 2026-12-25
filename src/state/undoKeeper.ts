import { withReadablePolicies } from '../model/appliedPolicies.ts'
import { withReadableBlockShapes } from '../model/blockShapes.ts'
import { CUSTOM_BLOCK_LIMIT } from '../model/defaults.ts'
import { withReadableResourceMatches } from '../model/resourceMatches.ts'
import { isRecord } from '../model/guards.ts'
import { contentChecksum } from '../model/stableText.ts'
import type { Model } from '../model/types.ts'
import { emptyHistory } from './history.ts'
import { tabStorage } from '../io/storage.ts'
import type { History } from './history.ts'

/*
 * The steps back, kept from one page load to the next for the diagram that is open again. They
 * live with the tab rather than with the browser, as the diagrams do not: another tab has its own,
 * and closing this one forgets them. The diagram itself is saved whatever happens; these are only
 * so that an edit made just before a reload can still be taken back.
 */

/** How many steps are kept. Fewer than the undo history holds, so a long session never fills the tab's storage. */
export const KEPT_STEPS = 40
/** How much text they may take up, in characters. When there is more, the oldest steps are left out. */
const KEPT_ROOM = 2_000_000

export const UNDO_KEY = 'sruja:undo'

/** The part of the browser's storage that is used. */
export type UndoStorage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

/**
 * The storage of the tab: the browser's own, a stand-in given by a test, or none at all when a test
 * gives none. Outside a browser there is none, and in one that blocks what sites keep it throws to
 * be read, which reads the same.
 */
let given: UndoStorage | null | undefined
export function useUndoStorage(where: UndoStorage | null): void {
  given = where
}
const storage = (): UndoStorage | null => (given === undefined ? tabStorage() : given)

/** Keeps the steps back from `drawn`, the diagram as it is on screen. When it has none, what was kept for another diagram goes. */
export function keepUndo(diagramId: string, history: History, drawn: Model): void {
  const where = storage()
  if (!where) return

  let steps = history.past.slice(-KEPT_STEPS)
  const checksum = steps.length === 0 ? '' : contentChecksum(drawn)
  try {
    for (;;) {
      const text = JSON.stringify(steps.length === 0 ? null : { diagramId, checksum, past: steps })
      if (text.length <= KEPT_ROOM || steps.length === 0) {
        where.setItem(UNDO_KEY, text)
        return
      }
      steps = steps.slice(1)
    }
  } catch {
    // Storage that is full, or closed to the page, is no reason to stop: the steps are a convenience.
  }
}

/**
 * The steps kept for a diagram. None when none were kept, when they were kept for another diagram, or when they no longer
 * read back as diagrams. None either when `stored`, the diagram as it was saved, is not the one the steps lead to: another
 * tab saved it since, and a step back would replace that newer version. Steps that would lose block types of `opening`,
 * the diagram as it opens, are left out.
 */
export function keptUndo(diagramId: string, stored: Model, opening: Model = stored): History {
  const where = storage()
  if (!where) return emptyHistory()

  try {
    const parsed: unknown = JSON.parse(where.getItem(UNDO_KEY) ?? 'null')
    if (!isRecord(parsed) || parsed.diagramId !== diagramId || !Array.isArray(parsed.past) || !parsed.past.every(isDiagram)) return emptyHistory()
    if (parsed.checksum !== contentChecksum(stored)) return emptyHistory()
    const past = stepsWithReadablePolicies(parsed.past as Model[]).map((step) => withReadableBlockShapes(withReadableResourceMatches(step)))
    return { past: stepsWithEveryBlockType(past, opening), future: [] }
  } catch {
    return emptyHistory()
  }
}

/**
 * Returns the steps after the last one with a policy that does not read. An older version kept such a step without
 * checking it. Going back to it would drop the policy, and the next save would then write the diagram without it.
 */
function stepsWithReadablePolicies(past: Model[]): Model[] {
  return past.slice(past.findLastIndex((step) => withReadablePolicies(step) !== step) + 1)
}

/**
 * Returns the steps after the last one that lacks a block type of the diagram, for a diagram over the limit. Versions
 * before the limit was refused opened such a diagram with the first twenty types only, and could keep steps of that
 * without saving it. No type can be added over the limit, so a step from this version has every type the diagram has.
 */
function stepsWithEveryBlockType(past: Model[], opening: Model): Model[] {
  const types = (opening.blocks ?? []).map((one) => one.type)
  if (types.length <= CUSTOM_BLOCK_LIMIT) return past
  const lacking = past.findLastIndex((step) => {
    const defined = new Set((step.blocks ?? []).map((one) => one.type))
    return !types.every((type) => defined.has(type))
  })
  return past.slice(lacking + 1)
}

const isDiagram = (value: unknown): boolean => isRecord(value) && Array.isArray(value.nodes) && Array.isArray(value.edges)
