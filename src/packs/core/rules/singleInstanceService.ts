import type { Rule } from '../../../rules/types.ts'

/** A service that runs as a single instance while other things depend on it. */
export const singleInstanceService: Rule = {
  id: 'core-single-instance-service',
  severity: 'high',
  question: 'What happens when this instance dies?',
  why: 'With one instance, a deploy, a crash or a lost node takes the service out entirely. Every caller sees errors until a replacement is up.',
  suggestion: 'Run at least two instances, or switch on autoscaling with a minimum of two.',
  evaluate: ({ nodes, edges, propsOf, isA, raise }) =>
    raise(
      nodes.filter(
        (node) => isA(node, 'service') && propsOf(node).instances === 1 && edges.some((edge) => edge.to === node.id),
      ),
    ),
}
