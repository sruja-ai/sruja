import type { Rule } from '../../../rules/types.ts'

/** A connection that retries but has no circuit breaker to stop the retries. */
export const retryWithoutBreaker: Rule = {
  id: 'core-retry-without-breaker',
  severity: 'warn',
  kind: 'advisory',
  question: 'What happens when retries pile onto a struggling dependency?',
  why: 'Retries multiply the load on a dependency that is already slow. When it is failing for everyone, retries turn a slowdown into an outage.',
  suggestion: 'Add a circuit breaker to this connection, and cap retries with backoff and jitter.',
  evaluate: ({ edges, propsOf, raise }) =>
    raise(edges.filter((edge) => Number(propsOf(edge).retries) > 0 && propsOf(edge).circuitBreaker !== true)),
}
