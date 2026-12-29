import { interactionOf } from '../../../model/connections.ts'
import { originalReason, originalSuggestion, type Rule } from '../../../rules/types.ts'

/** A connection that retries, and is not said to be safe to repeat. A read or a take does no harm twice. */
export const retryNotIdempotent: Rule = {
  id: 'core-retry-not-idempotent',
  severity: 'warn',
  kind: 'advisory',
  question: 'What happens if this goes through twice?',
  why: 'The first attempt may have succeeded even if the reply was lost. This connection is not marked Safe to repeat, so a retry could create a second order or payment.',
  suggestion: 'Check whether the receiver processes a write only once when you send it twice with the same request ID. Mark it Safe to repeat only after verifying that behavior.',
  evaluate: ({ edges, propsOf, raise }) =>
    raise(
      edges.filter((edge) => Number(propsOf(edge).retries) > 0 && propsOf(edge).idempotent !== true && !['reads', 'takes'].includes(interactionOf(edge))),
    ).map(finding => ({
      ...finding,
      // Saved answers and dismissal notes use the original wording as their key.
      [originalReason]: 'A retry is sent when no answer came back, which is also what happens when the first attempt did its work. Without care, a payment is taken twice or an order is placed twice.',
      [originalSuggestion]: 'Make the request safe to repeat, with a key the one receiving it remembers, and say so on this connection.',
    })),
}
