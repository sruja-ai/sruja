import { mergeFindings, presentationKey, runRules } from '../rules/engine.ts'
import type { PackManifest } from '../packs/types.ts'
import type { Model } from '../model/types.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { downloadBlob } from '../io/importExport.ts'
import { useDiagram } from './store.ts'
import { useDiagrams } from './diagrams.ts'

/*
 * What the review has cost, counted in this browser and sent nowhere: how many questions it raised,
 * how many were put aside, and how many a change settled. It is the way to measure noise in a pilot
 * (docs/evaluation/outside-testing.md): a person downloads the counts as a JSON file and sends it by
 * hand, and no service of the app sees a number of it.
 *
 * What was raised and what was put aside are read from each diagram as it is kept. What a change
 * settled can only be seen while it happens — a question that was open at the last change of the
 * diagram and is gone now, with nothing put aside — so those are counted as the app works and kept
 * for this session alone.
 */

/** The counts of one diagram: what was raised, how much of it was put aside, and what a change settled. */
export type DiagramStats = { id: string; name: string; raised: number; putAside: number; resolved: number }

export type ReviewStats = { generatedAt: string; totals: { raised: number; putAside: number; resolved: number }; diagrams: DiagramStats[] }

/** What was raised by one diagram: the cards asked of it, counting those put aside. */
function raisedOf(model: Model, packs: readonly PackManifest[]): Set<string> {
  const questions = mergeFindings(runRules(model, packs, { includeDismissed: true }))
  return new Set(questions.map(presentationKey))
}

/** The counts of one diagram, read from what it holds. */
export function statsOfDiagram(model: Model, packs: readonly PackManifest[]): { raised: number; putAside: number } {
  const raised = raisedOf(model, packs)
  const open = mergeFindings(runRules(model, packs)).length
  return { raised: raised.size, putAside: raised.size - open }
}

/**
 * What a change settled, per diagram, while this page has been open: each question that was open before a change of
 * the diagram and is gone after it, and not put aside. A question is one question however often it goes and comes
 * back — an undo brings it back, a redo settles it again, and it is still counted once — so what is kept is the
 * questions themselves, and one that comes back is taken out again.
 */
const settled = new Map<string, Set<string>>()
/** What the diagram on screen asked at its last change: what the next change is read against. Nothing until a diagram is seen. */
let asking: Set<string> | undefined

/** Reads one change of the diagram on screen: what it asks now, against what it asked at the change before. */
export function observeModel(id: string, model: Model, packs: readonly PackManifest[]): void {
  const now = raisedOf(model, packs)
  if (asking) {
    const kept = settled.get(id) ?? new Set<string>()
    for (const key of asking) if (!now.has(key)) kept.add(key)
    for (const key of now) kept.delete(key)
    if (kept.size > 0) settled.set(id, kept)
    else settled.delete(id)
  }
  asking = now
}

/** Reads a diagram put on screen — another one opened, not a change of this one — so the next change is read against it, and nothing is counted. */
export function observeOpened(model: Model, packs: readonly PackManifest[]): void {
  asking = raisedOf(model, packs)
}

/** What this session has seen settle for a diagram. A diagram never opened here says nothing was settled in it: the session cannot know. */
export function resolvedOf(id: string): number {
  return settled.get(id)?.size ?? 0
}

/** Forgets what this session has seen: one test's counts are not another's. */
export function resetResolved(): void {
  settled.clear()
  asking = undefined
}

/** The counts of every diagram kept here, per diagram and in total. Each diagram is asked with the packs it runs with. */
export function reviewStatsOf(diagrams: readonly StoredDiagram[], packsOf: (model: Model) => readonly PackManifest[], now = new Date()): ReviewStats {
  const rows = diagrams.map((diagram) => {
    const said = statsOfDiagram(diagram.model, packsOf(diagram.model))
    return { id: diagram.id, name: diagram.name, ...said, resolved: resolvedOf(diagram.id) }
  })
  return {
    generatedAt: now.toISOString(),
    totals: {
      raised: rows.reduce((sum, row) => sum + row.raised, 0),
      putAside: rows.reduce((sum, row) => sum + row.putAside, 0),
      resolved: rows.reduce((sum, row) => sum + row.resolved, 0),
    },
    diagrams: rows,
  }
}

/** Offers the counts of every diagram kept here as a .json file. Nothing is sent anywhere: the file is handed over by the browser, as a diagram file is. */
export function downloadReviewStats(diagrams: readonly StoredDiagram[], packsOf: (model: Model) => readonly PackManifest[]): void {
  const said = reviewStatsOf(diagrams, packsOf)
  const stamp = new Date().toISOString().slice(0, 10)
  downloadBlob(new Blob([`${JSON.stringify(said, null, 2)}\n`], { type: 'application/json' }), `review-stats-${stamp}.json`)
}

/**
 * Reads the open diagram's every change, from the moment this is called: this is what counts what a change settles.
 *
 * A change of the diagram on screen — an edit, an undo, a redo — always leaves the model it replaces at one end of the
 * history: the last step back, or the first step forward. A model with no history that holds the one before is another
 * diagram put on screen, and opening one is no change of the diagram that was there. It is read as opened, and nothing
 * is counted: the list of diagrams names the new one only after it is on screen, so it cannot be told apart by its id.
 */
export function observeOpenDiagram(): () => void {
  const start = useDiagram.getState()
  observeOpened(start.model, start.packs)
  return useDiagram.subscribe((state, before) => {
    if (state.model === before.model) return
    const changed = state.history === before.history || state.history.past.at(-1) === before.model || state.history.future[0] === before.model
    if (changed) observeModel(useDiagrams.getState().id, state.model, state.packs)
    else observeOpened(state.model, state.packs)
  })
}
