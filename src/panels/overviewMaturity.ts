import type { AssessmentSnapshot } from '../io/maturityHistory.ts'
import { maturityProgress } from '../model/maturityProgress.ts'

/** The compact subtitle of the overview's maturity button: how many assessments this revision holds,
    or what moved between the last two. It repeats nothing the saved snapshots already say, so no
    verification claims, no evidence text and no overall score appear on the button. */
export function overviewMaturity(history: readonly AssessmentSnapshot[], revision: string): string {
  if (history.length === 0) return 'No saved assessment'
  if (history[0]?.revision !== revision) return 'Reassess this revision'
  const matching = history.filter(snapshot => snapshot.revision === revision)
  const saved = `${matching.length} saved assessment${matching.length === 1 ? '' : 's'}`
  if (matching.length < 2) return saved
  const changed = maturityProgress(matching[1]!.rows, matching[0]!.rows)
    .filter(row => row.change !== 'unchanged').length
  return changed === 0 ? saved : `${changed} area${changed === 1 ? '' : 's'} changed`
}
