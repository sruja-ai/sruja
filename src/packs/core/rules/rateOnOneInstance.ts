import type { ModelNode } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'

/**
 * A block that says how many requests a second it is sized for, and runs one copy: the whole peak arrives at one place.
 * Asked of whatever runs copies — a service, a cache, a load balancer. With autoscaling on it is asked gently, since the
 * question is then what the autoscaler holds itself to.
 */
export const rateOnOneInstance: Rule = {
  id: 'core-rate-on-one-instance',
  severity: 'high',
  kind: 'invariant',
  question: 'What happens when the peak arrives and it has one instance?',
  why: 'The peak it is sized for arrives at one copy. Whatever that copy takes in a second is the whole take, and a deploy or a lost node stops it entirely while the peak keeps coming.',
  suggestion: 'Run at least two copies for the peak to split over, or switch on autoscaling with a minimum of two.',
  evaluate: ({ nodes, propsOf, raise }) => {
    const one = nodes.filter((node: ModelNode) => {
      const props = propsOf(node)
      return props.instances !== undefined && props.requestsPerSecond != null && props.instances === 1
    })
    return [
      ...raise(one.filter((node) => propsOf(node).autoscaling !== true)),
      ...raise(one.filter((node) => propsOf(node).autoscaling === true), {
        severity: 'warn',
        kind: 'advisory',
        why: 'The peak it is sized for arrives at one copy, and autoscaling can hold itself to a minimum of one: nothing says the peak is ever split.',
        suggestion: 'Say what the autoscaler holds itself to: a minimum of two keeps the peak split.',
      }),
    ]
  },
}
