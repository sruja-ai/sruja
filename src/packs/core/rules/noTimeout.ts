import { callOf } from '../../../model/connections.ts'
import type { ModelEdge, ModelNode } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'

/** A synchronous call with no timeout: a firm question when that is the decision, and a gentle one while none has been made. */
export const noTimeout: Rule = {
  id: 'core-no-timeout',
  severity: 'high',
  kind: 'invariant',
  question: 'What happens when the downstream hangs?',
  why: 'A synchronous call with no timeout waits as long as the downstream takes to answer. Workers, connections and threads pile up behind it, so one slow dependency can stall every service that calls it.',
  suggestion: 'Set a timeout on this connection that is shorter than your own caller waits, and decide what you return when it trips. If this call is meant to wait for good, put this question aside.',
  evaluate: ({ nodes, edges, propsOf, isA, raise }) => {
    // The question is about what piles up behind the caller. A person, an app on their own device and a system run by someone
    // else are outside the system: their own wait is theirs, and nothing of the system waits behind them. Neither is a load
    // balancer: it waits on its own settings, which this connection does not carry. What a service or a job calls is asked about,
    // though a job's line only gently.
    const outside = (node: ModelNode) =>
      isA(node, 'user') || isA(node, 'client') || isA(node, 'loadBalancer') || (isA(node, 'externalSystem') && propsOf(node).owned !== true)
    const notAsked = new Set(nodes.filter(outside).map((node) => node.id))
    // A call, a read and a write all wait for an answer; sending, taking and streaming do not.
    const waiting = edges.filter((edge) => callOf(edge) === 'sync' && !notAsked.has(edge.from))
    // A timeout of 0 says there is none on purpose. Empty says only that none has been chosen yet. A job's line is not
    // asked firmly at 0: a run that reads its input to the end waits for good on purpose, and nothing waits behind it.
    const startsAtJob = (edge: ModelEdge) => {
      const source = nodes.find((node) => node.id === edge.from)
      return source !== undefined && isA(source, 'job')
    }
    const onPurpose = waiting.filter((edge) => propsOf(edge).timeoutMs === 0 && !startsAtJob(edge))
    const unchosen = waiting.filter((edge) => propsOf(edge).timeoutMs == null)
    return [
      ...raise(onPurpose),
      ...raise(unchosen, {
        severity: 'warn',
        kind: 'advisory',
        why: 'No timeout has been chosen for this call yet. Until one is, it waits as long as the downstream takes.',
        suggestion: 'Pick a timeout shorter than your own caller waits, or enter 0 if this call really has none.',
      }),
    ]
  },
}
