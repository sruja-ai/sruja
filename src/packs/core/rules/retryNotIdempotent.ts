import { interactionOf } from '../../../model/connections.ts'
import type { Rule } from '../../../rules/types.ts'

/** A connection that retries, and is not said to be safe to repeat. A read or a take does no harm twice. */
export const retryNotIdempotent: Rule = {
  id: 'core-retry-not-idempotent',
  severity: 'warn',
  kind: 'advisory',
  question: 'What happens if this goes through twice?',
  why: 'A retry is sent when no answer came back, and that is also what it looks like when the first attempt did its work and the reply was lost. So the repeat can arrive after the receiver has already acted, and a second payment or order may go through. Safe to repeat is not said on this connection, so the review cannot tell either way.',
  suggestion: 'Check that the one at the other end keeps the request ID of a write and ignores a second request with the same ID. If it does, switch on Safe to repeat on this connection. If it does not, give the repeat a key the receiver remembers.',
  evaluate: ({ edges, propsOf, raise }) =>
    raise(
      edges.filter((edge) => Number(propsOf(edge).retries) > 0 && propsOf(edge).idempotent !== true && !['reads', 'takes'].includes(interactionOf(edge))),
    ),
}
