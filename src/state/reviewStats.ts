import { mergeFindings, presentationKey, questionKey, runRules } from '../rules/engine.ts'
import type { PackManifest } from '../packs/types.ts'
import { withLostRetriesRestored } from '../io/lostRetryEvidence.ts'
import type { Model } from '../model/types.ts'
import { calendarToday } from '../model/today.ts'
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
 * for this session alone. One that is gone only because a retry count is no longer recorded is not
 * counted, until the count is recorded again and answers it.
 */

/** The counts of one diagram: what was raised, how much of it was put aside, and what a change settled. */
export type DiagramStats = { id: string; name: string; raised: number; putAside: number; resolved: number }

export type ReviewStats = { generatedAt: string; totals: { raised: number; putAside: number; resolved: number }; diagrams: DiagramStats[] }

/** What one diagram asks, counting what is put aside: each card by its on-screen name, and the saved key its question keeps. */
function askedOf(model: Model, packs: readonly PackManifest[]): Map<string, string> {
  const questions = mergeFindings(runRules(model, packs, { includeDismissed: true }))
  return new Map(questions.map((question) => [presentationKey(question), questionKey(question)]))
}

/** What was raised by one diagram: the cards asked of it, counting those put aside. */
function raisedOf(model: Model, packs: readonly PackManifest[]): Set<string> {
  return new Set(askedOf(model, packs).keys())
}

/** The counts of one diagram, read from what it holds. */
export function statsOfDiagram(model: Model, packs: readonly PackManifest[]): { raised: number; putAside: number } {
  const raised = raisedOf(model, packs)
  const open = mergeFindings(runRules(model, packs)).length
  return { raised: raised.size, putAside: raised.size - open }
}

/**
 * What a change settled, per diagram, while this page has been open: each question that was open before a change of
 * the diagram and is gone after it, and not put aside. A question is its saved key, the same one however it came
 * out: gone means no card carries that key, so a card that only changed its on-screen name — a confirmation
 * merging an unverified card into its proven twin — is still asked. A question is one question however often it
 * goes and comes back — an undo brings it back, a redo settles it again, and it is still counted once — so its
 * key is taken out again as soon as any card carries it, under whatever name and outcome it returns.
 */
const settled = new Map<string, Set<string>>()
/**
 * The diagram on screen at its last change: the saved keys of the questions still open, those waiting on a lost retry
 * count included, and the model with such counts put back, to read the next change against. Undefined until a diagram is seen.
 */
let lastSeen: { open: Set<string>; model: Model } | undefined

/** The saved keys of the questions a diagram asks, counting those put aside. */
const savedKeysOf = (model: Model, packs: readonly PackManifest[]): Set<string> => new Set(askedOf(model, packs).values())

/** Reads one change of the diagram on screen: what it asks now, against what was open at the change before. */
export function observeModel(id: string, model: Model, packs: readonly PackManifest[]): void {
  const askedNow = savedKeysOf(model, packs)
  if (lastSeen === undefined) {
    lastSeen = { open: askedNow, model }
    return
  }
  const restored = withLostRetriesRestored(lastSeen.model, model)
  const askedWhenRestored = restored === model ? askedNow : savedKeysOf(restored, packs)
  const kept = settled.get(id) ?? new Set<string>()
  const open = new Set(askedNow)
  for (const saved of lastSeen.open) {
    if (askedNow.has(saved)) continue
    if (askedWhenRestored.has(saved)) open.add(saved)
    else kept.add(saved)
  }
  for (const saved of askedNow) kept.delete(saved)
  if (kept.size > 0) settled.set(id, kept)
  else settled.delete(id)
  lastSeen = { open, model: restored }
}

/** Reads a diagram put on screen — another one opened, not a change of this one — so the next change is read against it, and nothing is counted. */
export function observeOpened(model: Model, packs: readonly PackManifest[]): void {
  lastSeen = { open: savedKeysOf(model, packs), model }
}

/** What this session has seen settle for a diagram. A diagram never opened here says nothing was settled in it: the session cannot know. */
export function resolvedOf(id: string): number {
  return settled.get(id)?.size ?? 0
}

/** Forgets what this session has seen: one test's counts are not another's. */
export function resetResolved(): void {
  settled.clear()
  lastSeen = undefined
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
  downloadBlob(new Blob([`${JSON.stringify(said, null, 2)}\n`], { type: 'application/json' }), `review-stats-${calendarToday()}.json`)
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
