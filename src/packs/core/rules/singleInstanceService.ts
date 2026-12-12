import type { ModelNode } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'

const WHY = 'With one instance, a deploy, a crash or a lost node takes the service out entirely. Every caller sees errors until a replacement is up.'

/** What is asked when nothing in the diagram calls the service. Nobody gets errors while it is down, so it is not asked as firmly. */
const NOT_CALLED = {
  severity: 'warn',
  why: 'Nothing in this diagram calls this service: it is started by a caller that is not drawn, by messages it takes, or by a clock or a trigger. With one instance, a deploy, a crash or a lost node stops its work, and no caller is there to notice.',
  suggestion: 'Run at least two instances, or switch on autoscaling with a minimum of two. If it starts from a clock and ends, draw it as a job, which asks whether a run can start again and who notices when it does not run.',
} as const

/**
 * A service that runs as a single instance while something depends on it: something calls it, or waits on what it sends.
 * A service nothing is joined to is left alone.
 */
export const singleInstanceService: Rule = {
  id: 'core-single-instance-service',
  severity: 'high',
  question: 'What happens when this instance dies?',
  why: WHY,
  suggestion: 'Run at least two instances, or switch on autoscaling with a minimum of two.',
  evaluate: ({ nodes, edges, propsOf, isA, raise }) => {
    const called = (node: ModelNode) => edges.some((edge) => edge.to === node.id)
    const joined = (node: ModelNode) => edges.some((edge) => edge.from === node.id || edge.to === node.id)
    const keepsState = (node: ModelNode) => propsOf(node).stateless === false
    const one = nodes.filter((node) => isA(node, 'service') && propsOf(node).instances === 1 && joined(node))

    return [
      ...raise(one.filter((node) => called(node) && !keepsState(node))),
      // One instance with state of its own loses more than its answers when it goes.
      ...raise(one.filter((node) => called(node) && keepsState(node)), { why: `${WHY} It keeps state of its own, so a replacement starts without it.` }),
      ...raise(one.filter((node) => !called(node)), NOT_CALLED),
    ]
  },
}
