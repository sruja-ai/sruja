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

const ruleKeyOf = (card: Question): string => JSON.stringify([card.packId, card.ruleId])

/**
 * Picks up to three original review cards to start from when more than three are open.
 * Ranks violated invariants, unverified invariants, then high/warn/info advisories, preserving
 * input order for ties, and prefers distinct `(packId, ruleId)` rules before repeating a rule.
 */
export function startHere(cards: readonly Question[]): Question[] {
  if (cards.length <= MAX_START_HERE) return []

  const ranked = cards
    .map((card, index) => ({ card, rank: rankOf(card), index }))
    .toSorted((a, b) => a.rank - b.rank || a.index - b.index)

  const seenRules = new Set<string>()
  const picked: Question[] = []
  const repeats: Question[] = []

  for (const { card } of ranked) {
    const key = ruleKeyOf(card)
    if (seenRules.has(key)) {
      repeats.push(card)
    } else {
      seenRules.add(key)
      picked.push(card)
      if (picked.length === MAX_START_HERE) return picked
    }
  }

  for (const card of repeats) {
    picked.push(card)
    if (picked.length === MAX_START_HERE) break
  }

  return picked
}
