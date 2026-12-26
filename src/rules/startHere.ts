import type { Question } from './engine.ts'
import type { Severity } from './types.ts'

const MAX_START_HERE = 3

const SEVERITY_RANK: Record<Severity, number> = {
  high: 2,
  warn: 3,
  info: 4,
}

/** Violated invariants first, then unverified invariants, then advisories by severity. */
function rankOf(card: Question): number {
  if (card.kind === 'invariant') return card.outcome === 'unverified' ? 1 : 0
  return SEVERITY_RANK[card.severity]
}

// Sorting is stable. Each of the three slots prefers a rule we have not shown yet.
export function startHere(cards: readonly Question[]): Question[] {
  if (cards.length <= MAX_START_HERE) return []
  const ranked = cards.toSorted((a, b) => rankOf(a) - rankOf(b))
  const picked: Question[] = []
  for (const card of ranked) {
    if (picked.some(previous => previous.packId === card.packId && previous.ruleId === card.ruleId)) continue
    picked.push(card)
    if (picked.length === MAX_START_HERE) return picked
  }
  return picked.concat(ranked.filter(card => !picked.includes(card))).slice(0, MAX_START_HERE)
}
