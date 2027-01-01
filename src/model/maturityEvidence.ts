import { isConfirmed, needsConfirmation } from './evidence.ts'
import type { ModelEdge, ModelNode } from './types.ts'

/** How many blocks and connections stand on settled evidence, counted by item. */
export type MaturityEvidenceCounts = {
  /** All supplied items, regardless of evidence. */
  total: number
  /** The item states no evidence of its own: nothing is recorded at the empty key. */
  missing: number
  /** Some entry of the item is explicitly marked unknown. */
  unknown: number
  /** Some non-unknown entry still needs a person to check it. */
  assumed: number
  /** The whole-item statement is explicitly confirmed and no entry is left unresolved. */
  confirmed: number
}

/** An item can lack whole-item evidence and still have both unknown and assumed properties. */
export function maturityEvidence(items: readonly (ModelNode | ModelEdge)[]): MaturityEvidenceCounts {
  const counts = { total: items.length, missing: 0, unknown: 0, assumed: 0, confirmed: 0 }
  for (const item of items) {
    const whole = item.evidence?.['']
    const entries = Object.values(item.evidence ?? {})
    const unknown = entries.some(entry => entry.certainty === 'unknown')
    const assumed = entries.some(entry => entry.certainty !== 'unknown' && needsConfirmation(entry))
    if (!whole) counts.missing++
    if (unknown) counts.unknown++
    if (assumed) counts.assumed++
    if (!unknown && !assumed && isConfirmed(whole)) counts.confirmed++
  }
  return counts
}
