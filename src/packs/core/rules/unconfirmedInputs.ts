import { needsConfirmation } from '../../../model/evidence.ts'
import type { EvidenceRecord, ModelEdge, ModelNode } from '../../../model/types.ts'

/**
 * The named properties of a block or connection whose recorded values were inferred or generated and
 * never confirmed: the numbers a rule leans on that a person still has to check. A value with no
 * evidence of its own was entered or came from a default, so it is not a guess. A guess about the
 * element as a whole — the mark a new or rewritten proposal carries — covers every number on it.
 */
export function unconfirmedInputsOf(target: ModelNode | ModelEdge, keys: readonly string[]): string[] {
  const evidence: EvidenceRecord | undefined = target.evidence
  if (evidence?.[''] !== undefined && needsConfirmation(evidence[''])) return [...keys]
  return keys.filter((key) => evidence?.[key] !== undefined && needsConfirmation(evidence[key]))
}

/**
 * The reason an invariant gives when its decision leans on a guess: it names the inputs, so the review
 * knows what to confirm before taking the result as proven.
 */
export function restingOn(inputs: readonly string[]): string {
  return `This rests on ${inputs.join(', ')}, which nobody has confirmed.`
}
