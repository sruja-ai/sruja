import { interactionOf } from '../../../model/connections.ts'
import type { Rule } from '../../../rules/types.ts'

/** A connection that retries, and is not said to be safe to repeat. A read or a take does no harm twice. */
export const retryNotIdempotent: Rule = {
  id: 'core-retry-not-idempotent',
  severity: 'warn',
  kind: 'advisory',
  question: 'What happens if this goes through twice?',
  why: 'A retry is sent when no answer came back, which is also what happens when the first attempt did its work. Without care, a payment is taken twice or an order is placed twice.',
  suggestion: 'Make the request safe to repeat, with a key the one receiving it remembers, and say so on this connection.',
  evaluate: ({ edges, propsOf, raise }) =>
    raise(
      edges.filter((edge) => Number(propsOf(edge).retries) > 0 && propsOf(edge).idempotent !== true && !['reads', 'takes'].includes(interactionOf(edge))),
    ),
}
