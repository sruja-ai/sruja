import { plural } from '../model/summary.ts'
import type { Model } from '../model/types.ts'
import type { Finding } from '../rules/types.ts'

/** The keys with the one named in or out: a card's list is open or closed. */
export function toggled(keys: readonly string[], key: string): string[] {
  return keys.includes(key) ? keys.filter((one) => one !== key) : [...keys, key]
}

/** What a question is about when it is several things: "4 blocks", "2 connections", or both. */
export function severalOf(findings: readonly Finding[], model: Model): string {
  let blocks = 0
  let connections = 0
  for (const finding of findings) {
    if (model.edges.some((edge) => edge.id === finding.targetId)) connections += 1
    else blocks += 1
  }
  const count = (n: number, word: string) => (n === 0 ? '' : plural(n, word))
  return [count(blocks, 'block'), count(connections, 'connection')].filter((part) => part !== '').join(' · ')
}

/**
 * What the review says with no question on show. It is not always that the blocks are not joined: a drawing can be
 * joined and asked nothing, because the rules do not check everything, or it can have had every question put aside.
 * Saying "connect the blocks" to a joined drawing sent someone looking for a fault that was not there.
 */
export function emptyReview(model: Model, { putAside, answered, canEdit }: { putAside: number; answered: number; canEdit: boolean }): string {
  if (answered > 0) return putAside > 0 ? 'All questions have been answered or put aside.' : 'All questions have been answered.'
  if (putAside > 0) return 'Every question about this diagram has been put aside.'
  if (canEdit && model.nodes.length === 0) return 'Add a few blocks and connect them. The questions a design review should raise appear here.'
  if (canEdit && model.edges.length === 0) {
    if (model.nodes.length === 1) return 'Add a second block to show what this block connects to.'
    return 'Drag from the dot on one block to the other block. Review updates as you draw.'
  }
  return 'No questions from the current rules. They do not check everything.'
}
