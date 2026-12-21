import type { Rule } from '../../../rules/types.ts'

/** A service that keeps state of its own while it runs as more than one instance. With one instance, the question about that instance says what is kept. */
export const statefulService: Rule = {
  id: 'core-stateful-service',
  severity: 'warn',
  kind: 'advisory',
  question: 'What happens to its state when an instance dies?',
  why: 'This service keeps state of its own: sessions, local files or data held in memory. A request that lands on another instance does not find it, and what one instance held is gone when that instance goes.',
  suggestion: 'Keep the state where every instance reaches it, in a store that outlives the instance, or make sure each person always reaches the same one.',
  evaluate: ({ nodes, propsOf, isA, raise }) =>
    raise(nodes.filter((node) => isA(node, 'service') && propsOf(node).stateless === false && Number(propsOf(node).instances) > 1)),
}
