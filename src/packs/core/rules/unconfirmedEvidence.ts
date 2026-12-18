import type { Evidence } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'

/** The reasons a value was guessed: supplied by inference or generation rather than by a person or an import. */
function needsAPerson(origin: Evidence['origin']): boolean {
  return origin === 'inferred' || origin === 'generated'
}

function whyOf(key: string, evidence: Evidence): string {
  const made = evidence.origin === 'generated' ? 'generated' : 'inferred'
  const by = evidence.tool ?? evidence.actor
  const sure = evidence.confidence === undefined ? '' : ` with confidence ${evidence.confidence}`
  return `${key} was ${made}${by === undefined ? '' : ` by ${by}`}${sure}, and nobody has confirmed it. A value no person decided cannot settle an invariant.`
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
  question: 'Has a person checked this value?',
  why: 'A value that was inferred or generated is a guess until someone confirms it. A review that takes it as decided can pass on something nobody chose.',
  suggestion: 'Check the value against its source and confirm it, or enter it yourself.',
  evaluate: ({ nodes, edges, raise }) =>
    [...nodes, ...edges].flatMap((target) =>
      Object.entries(target.evidence ?? {}).flatMap(([key, evidence]) => {
        if (!needsAPerson(evidence.origin) || evidence.confirmedBy !== undefined) return []
        return raise([target], { outcome: 'unverified', why: whyOf(key, evidence) })
      }),
    ),
}
