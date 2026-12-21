import type { ModelEdge, ModelNode } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'

const WHY = 'With one instance, a deploy, a crash or a lost node takes the service out entirely. Every caller sees errors until a replacement is up.'

/** What is said besides, of a service that keeps state of its own: a replacement starts empty. */
const STARTS_WITHOUT = 'It keeps state of its own, so a replacement starts without it.'

/** What a second copy of a service that keeps state asks for before it is an answer. Found on the live site: a matching engine drawn with one instance was told only to run at least two. */
const KEEPS_STATE_ASKED = 'Run a second copy, and say how its state is replicated, who takes over when this instance dies, and how two active copies are prevented.'

/** Work that starts from a clock and ends is asked about as a job, which has no instances. */
const AS_A_JOB = 'If it starts from a clock and ends, draw it as a job, which asks whether a run can start again and who notices when it does not run.'

/** What is asked when nothing in the diagram calls the service. Nobody gets errors while it is down, so it is not asked as firmly. */
const NOT_CALLED = {
  severity: 'warn',
  why: 'Nothing in this diagram calls this service: it is started by a caller that is not drawn, by messages it takes, or by a clock or a trigger. With one instance, a deploy, a crash or a lost node stops its work, and no caller is there to notice.',
  suggestion: `Run at least two instances, or switch on autoscaling with a minimum of two. ${AS_A_JOB}`,
} as const

/**
 * A service that runs as a single instance while something is joined to it. One that is called is asked firmly: every
 * caller gets errors while it is down. One that nothing calls, which waits on what arrives to it or sends on its own
 * clock, is asked gently. A service nothing is joined to is left alone. One that keeps state of its own is told apart
 * from one that does not: a second copy of it is no answer until its state reaches that copy.
 */
export const singleInstanceService: Rule = {
  id: 'core-single-instance-service',
  severity: 'high',
  kind: 'advisory',
  question: 'What happens when this instance dies?',
  why: WHY,
  suggestion: 'Run at least two instances, or switch on autoscaling with a minimum of two.',
  evaluate: ({ nodes, edges, propsOf, isA, raise }) => {
    // A queue that hands to a service is not a caller: it is drawn with the arrow from the queue, and nothing calls.
    const handedBy = (edge: ModelEdge) => {
      const source = nodes.find((node) => node.id === edge.from)
      return source !== undefined && isA(source, 'queue')
    }
    const called = (node: ModelNode) => edges.some((edge) => edge.to === node.id && !handedBy(edge))
    const joined = (node: ModelNode) => edges.some((edge) => edge.from === node.id || edge.to === node.id)
    const keepsState = (node: ModelNode) => propsOf(node).stateless === false
    const one = nodes.filter((node) => isA(node, 'service') && propsOf(node).instances === 1 && joined(node))

    return [
      ...raise(one.filter((node) => called(node) && !keepsState(node))),
      // One instance with state of its own loses more than its answers when it goes, and a second copy of it asks for more than a number.
      ...raise(one.filter((node) => called(node) && keepsState(node)), { why: `${WHY} ${STARTS_WITHOUT}`, suggestion: KEEPS_STATE_ASKED }),
      ...raise(one.filter((node) => !called(node) && !keepsState(node)), NOT_CALLED),
      ...raise(one.filter((node) => !called(node) && keepsState(node)), { ...NOT_CALLED, why: `${NOT_CALLED.why} ${STARTS_WITHOUT}`, suggestion: `${KEEPS_STATE_ASKED} ${AS_A_JOB}` }),
    ]
  },
}
