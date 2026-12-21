import { needsConfirmation } from '../../../model/evidence.ts'
import type { EvidenceRecord, ModelEdge, ModelNode } from '../../../model/types.ts'

/**
 * Whether the element itself is the guess: a proposal that adds or rewrites a block or connection is
 * marked as a whole, and until a person confirms it, every number on it carries the same doubt.
 */
export function elementUnconfirmed(target: ModelNode | ModelEdge): boolean {
  const entry = target.evidence?.['']
  return entry !== undefined && needsConfirmation(entry)
}

/**
 * The named properties of a block or connection whose recorded values were inferred or generated and
 * never confirmed: the numbers a rule leans on that a person still has to check. A value with no
 * evidence of its own was entered or came from a default, so it is not a guess.
 */
export function unconfirmedInputsOf(target: ModelNode | ModelEdge, keys: readonly string[]): string[] {
  const evidence: EvidenceRecord | undefined = target.evidence
  return keys.filter((key) => evidence?.[key] !== undefined && needsConfirmation(evidence[key]))
}

/**
 * The reason an invariant gives when its decision leans on a guess: it names the inputs, so the review
 * knows what to confirm before taking the result as proven.
 */
export function restingOn(inputs: readonly string[]): string {
  return `This rests on ${inputs.join(', ')}, which nobody has confirmed.`
}
