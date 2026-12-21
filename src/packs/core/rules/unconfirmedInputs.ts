import { interactionOf } from '../../../model/connections.ts'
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
 * The property whether a line waits is read from: what the connection does when it says one of the
 * known things, and otherwise whether the caller waits, as a file written before that was recorded
 * says it. It is asked of the connection itself: whether the caller waits is what is read when
 * changing it changes what the connection is read as.
 */
const waitingReadFrom = (edge: ModelEdge): 'interaction' | 'call' => {
  const readAs = (call: 'sync' | 'async') => interactionOf({ props: { ...edge.props, call } })
  return readAs('sync') === readAs('async') ? 'interaction' : 'call'
}

/**
 * The doubt a line carries when whether it waits is itself a guess, named for the reason of an
 * unverified result: nothing when the waiting was chosen, or comes from what a connection is read as
 * when nothing says. Only the property the waiting is read from is asked about: the form writes what
 * a connection does beside whether the caller waits and leaves the evidence of the other as it was,
 * so a guess left on that one is no doubt about what was chosen.
 */
export function waitingGuessedOn(edge: ModelEdge, nameOf: (id: string) => string): string[] {
  return unconfirmedInputsOf(edge, [waitingReadFrom(edge)]).length === 0 ? [] : [`whether ${nameOf(edge.from)} waits for ${nameOf(edge.to)}`]
}

/**
 * The reason an invariant gives when its decision leans on a guess: it names the inputs, so the review
 * knows what to confirm before taking the result as proven.
 */
export function restingOn(inputs: readonly string[]): string {
  return `This rests on ${inputs.join(', ')}, which nobody has confirmed.`
}
