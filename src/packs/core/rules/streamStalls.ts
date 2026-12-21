import { interactionOf } from '../../../model/connections.ts'
import type { ModelNode } from '../../../model/types.ts'
import type { Rule } from '../../../rules/types.ts'

/**
 * A stream that goes to or comes from a service or a job, with no time set for how long it may send nothing. It is
 * asked firmly when none is the decision, and gently while none has been chosen. A stream between two things outside
 * the system is not asked about: their own wait is theirs.
 */
export const streamStalls: Rule = {
  id: 'core-stream-stalls',
  severity: 'high',
  kind: 'advisory',
  question: 'What happens when this stream stalls?',
  why: 'A stream stays open while both ends keep it. If the other end stops sending without closing it, nothing says when to give up, so a connection, a session or a person\'s screen can be left waiting for good.',
  suggestion: 'Decide how long this stream may send nothing before it is treated as lost, put that time on this connection, and say what happens then.',
  evaluate: ({ nodes, edges, propsOf, isA, raise }) => {
    const inside = (id: string): boolean => {
      const block: ModelNode | undefined = nodes.find((node) => node.id === id)
      return block !== undefined && (isA(block, 'service') || isA(block, 'job'))
    }
    const streams = edges.filter((edge) => interactionOf(edge) === 'stream' && (inside(edge.from) || inside(edge.to)))
    // A timeout of 0 says there is none on purpose. Empty says only that none has been chosen yet.
    const onPurpose = streams.filter((edge) => propsOf(edge).timeoutMs === 0)
    const unchosen = streams.filter((edge) => propsOf(edge).timeoutMs == null)

    return [
      ...raise(onPurpose),
      ...raise(unchosen, {
        severity: 'warn',
        why: 'No time has been chosen for how long this stream may send nothing. Until one has, it stays open for as long as both ends keep it.',
        suggestion: 'Decide how long it may send nothing before it is treated as lost, or enter 0 if it really has no such time.',
      }),
    ]
  },
}
