import { needsConfirmation } from '../../../model/evidence.ts'
import type { Evidence } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'

/**
 * The words of the question, the same whatever tool made the guess or how sure it was. Those are
 * shown beside the value; a key that copied them would carry them into every saved comment and
 * dismissal. The origin stays, so a shared copy that keeps only the origin asks the same question.
 */
function whyOf(key: string, evidence: Evidence): string {
  if (evidence.certainty && key !== 'retries') return 'A design question is open. Review the investigation in Properties.'
  if (evidence.certainty) return evidence.certainty === 'unknown'
    ? 'The retry count is unknown. Check whether the caller retries.'
    : 'The retry count is a working assumption. Check it against the caller’s retry policy.'
  const made = evidence.origin === 'generated' ? 'generated' : 'inferred'
  // The '' key is the block or connection itself, not one of its properties, so it has no name to quote.
  const what = key === '' ? 'The block or connection' : key
  return `${what} was ${made}, and nobody has confirmed it. A value no person decided cannot settle an invariant.`
}

/**
 * A property that was inferred or generated and not confirmed: the review cannot rely on it, so it
 * is unverified rather than proven. Confirming it (leaving its origin as it was) ends the question;
 * changing the value is expected to drop the confirmation with it.
 */
export const unconfirmedEvidence: Rule = {
  id: 'core-unconfirmed-evidence',
  severity: 'warn',
  kind: 'invariant',
  // Provenance is asked about everywhere: a line that depends on something has no traffic to decide,
  // but a value nobody confirmed on it is still a guess, and must not go quiet by being a dependency.
  inside: true,
  question: 'Has a person checked this value?',
  why: 'A value that was inferred or generated is a guess until someone confirms it. A review that takes it as decided can pass on something nobody chose.',
  suggestion: 'Check the value against its source and confirm it, or enter it yourself.',
  evaluate: ({ nodes, edges, raise }) =>
    [...nodes, ...edges].flatMap((target) =>
      Object.entries(target.evidence ?? {}).flatMap(([key, evidence]) => {
        if (!needsConfirmation(evidence)) return []
        // The property is part of what the finding is, so two guesses on one target are two.
        return raise([target], { outcome: 'unverified', why: whyOf(key, evidence), propertyKey: key })
      }),
    ),
}
