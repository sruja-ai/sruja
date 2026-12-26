import { mergeFindings, questionKey, type Question } from '../rules/engine.ts'
import { findingKey, type Finding } from '../rules/types.ts'
import type { Model } from '../model/types.ts'

export type ReviewCounts = { questions: number; places: number; proven: number; unverified: number }

/** Count cards within a diagram. CI still evaluates answered and dismissed invariants. */
export function reviewCounts(open: readonly Question[], all: readonly Question[] = open): ReviewCounts {
  const counts = { questions: open.length, places: 0, proven: 0, unverified: 0 }
  for (const card of open) counts.places += card.findings.length
  for (const card of all) {
    if (card.kind !== 'invariant') continue
    if (card.outcome === 'unverified') counts.unverified++
    else counts.proven++
  }
  return counts
}

export function reviewCards(model: Model, included: readonly Finding[]) {
  const dismissed = new Set(model.dismissed)
  const answered = new Set(model.comments?.map(c => c.target))
  const all = mergeFindings(included)
  const active = dismissed.size ? mergeFindings(included.filter(f => !dismissed.has(findingKey(f)))) : all
  const open = answered.size ? active.filter(q => !answered.has(questionKey(q))) : active
  return { active, open, counts: reviewCounts(open, all) }
}

export function questionWords({ questions, places }: Pick<ReviewCounts, 'questions' | 'places'>) {
  return questions + (questions === 1 ? ' question' : ' questions') + (places > questions ? ' in ' + places + ' places' : '')
}

export function blockerWords({ proven, unverified }: Pick<ReviewCounts, 'proven' | 'unverified'>) {
  return proven + ' proven · ' + unverified + ' unverified'
}

export function sumReviewCounts(parts: readonly ReviewCounts[]): ReviewCounts {
  const total = reviewCounts([])
  for (const part of parts) {
    total.questions += part.questions
    total.places += part.places
    total.proven += part.proven
    total.unverified += part.unverified
  }
  return total
}
