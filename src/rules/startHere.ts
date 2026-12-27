import type { Question } from './engine.ts'
import type { Severity } from './types.ts'

const MAX_START_HERE = 3

/** Asks for a value to be confirmed and says nothing about the design. An imported diagram asks it of nearly every block. */
export const CONFIRMATION_RULE = 'core-unconfirmed-evidence'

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

/**
 * Returns up to three design questions to read first, or none when the whole list is that short. Each slot prefers a
 * rule not shown yet. Values waiting for confirmation are left to their pack's list.
 */
export function startHere(cards: readonly Question[]): Question[] {
  if (cards.length <= MAX_START_HERE) return []
  const ranked = cards.filter(card => card.ruleId !== CONFIRMATION_RULE).toSorted((a, b) => rankOf(a) - rankOf(b))
  const picked: Question[] = []
  for (const card of ranked) {
    if (picked.some(previous => previous.packId === card.packId && previous.ruleId === card.ruleId)) continue
    picked.push(card)
    if (picked.length === MAX_START_HERE) return picked
  }
  return picked.concat(ranked.filter(card => !picked.includes(card))).slice(0, MAX_START_HERE)
}
