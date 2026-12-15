import { askedKey, mergeFindings, runRules } from '../rules/engine.ts'
import type { PackManifest } from '../packs/types.ts'
import type { Model } from '../model/types.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { downloadBlob } from '../io/importExport.ts'
import { useDiagram } from './store.ts'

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

/** What was raised by one diagram: the questions asked of it, counting those put aside. */
function raisedOf(model: Model, packs: readonly PackManifest[]): Set<string> {
  const asked = mergeFindings(runRules(model, packs, { includeDismissed: true }))
  return new Set(asked.map(askedKey))
}

/** The counts of one diagram, read from what it holds. */
export function statsOfDiagram(model: Model, packs: readonly PackManifest[]): { raised: number; putAside: number } {
  const raised = raisedOf(model, packs)
  const open = mergeFindings(runRules(model, packs)).length
  return { raised: raised.size, putAside: raised.size - open }
}

/** What a change settled, per diagram, while this page has been open: a question that was open at the diagram's last change and is gone now, and not put aside. */
const settled = new Map<string, number>()
const openBefore = new Map<string, Set<string>>()

/** Reads one change of a diagram: what it asks now, against what it asked at the change before. */
export function observeModel(id: string, model: Model, packs: readonly PackManifest[]): void {
  const now = raisedOf(model, packs)
  const before = openBefore.get(id)
  if (before) {
    let gone = 0
    for (const key of before) if (!now.has(key)) gone++
    if (gone > 0) settled.set(id, (settled.get(id) ?? 0) + gone)
  }
  openBefore.set(id, now)
}

/** What this session has seen settle for a diagram. A diagram never opened here says nothing was settled in it: the session cannot know. */
export function resolvedOf(id: string): number {
  return settled.get(id) ?? 0
}

/** Forgets what this session has seen: one test's counts are not another's. */
export function resetResolved(): void {
  settled.clear()
  openBefore.clear()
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

/** The diagram said to arrive next, whose first change is its own however the two stores stand while it lands. */
let arriving: string | null = null

/** Says which diagram is about to be put on screen, so the change that brings it is counted as its own and not as the open diagram's settling. */
export function arrivingDiagram(id: string): void {
  arriving = id
}

/** Reads the open diagram's every change, from the moment this is called: this is what counts what a change settles. The id of the open diagram is read fresh for every change, and one said to arrive is believed. */
export function observeOpenDiagram(idOf: () => string): () => void {
  return useDiagram.subscribe((state, before) => {
    if (state.model === before.model) return
    const id = arriving ?? idOf()
    arriving = null
    observeModel(id, state.model, state.packs)
  })
}
