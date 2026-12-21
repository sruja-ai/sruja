import type { Rule } from '../../../rules/types.ts'
import { joined } from './joined.ts'

/**
 * A load balancer that runs as a single instance while something is joined to it: everything that comes into the system
 * by it reaches nothing while it is down. Two is what a load balancer starts with, so one is asked about only where it
 * was chosen. One that nothing is joined to has just been placed.
 */
export const loadBalancerOneInstance: Rule = {
  id: 'core-load-balancer-one-instance',
  severity: 'high',
  kind: 'advisory',
  question: 'What happens when this load balancer goes down?',
  why: 'Everything that comes this way reaches nothing while it is down. With one instance, a deploy, a crash or a lost node takes it out, and nothing behind it can be reached until a replacement is up.',
  suggestion: 'Run at least two instances. A load balancer run by a cloud provider, which already stands in for several, is two here.',
  evaluate: (context) => {
    const { nodes, propsOf, isA, raise } = context
    // Two is what a load balancer starts with, so one is asked about only where it was chosen.
    return raise(nodes.filter((node) => isA(node, 'loadBalancer') && propsOf(node).instances === 1 && joined(context, node.id)))
  },
}
