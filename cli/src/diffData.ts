import { compareDesigns, diffDesigns, summarizeChanges } from '../../src/io/compare.ts'
import type { Review } from './review.ts'

/** What changed between two reviews of a drawing: the lines a watcher reads, and the questions settled, added or kept. */
export function diffData(before: Review, after: Review): { lines: string[]; settled: string[]; added: string[]; kept: string[] } {
  const changes = diffDesigns(before.model, after.model)
  // The earlier drawing is "mine" here: what it asks and the later one does not is what the change settles.
  const questions = compareDesigns(before.model, after.model, before.packs, after.packs)
  const nameOf = (id: string) => after.model.nodes.find((node) => node.id === id)?.name ?? before.model.nodes.find((node) => node.id === id)?.name ?? id
  return {
    lines: summarizeChanges(changes, questions, nameOf),
    settled: questions.settled.map((question) => question.question),
    added: questions.added.map((question) => question.question),
    kept: questions.kept.map((question) => question.question),
  }
}
