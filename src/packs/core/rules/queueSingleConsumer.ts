import { takenFrom } from './takenFrom.ts'
import type { Rule } from '../../../rules/types.ts'

/** A queue that one worker takes messages from. */
export const queueSingleConsumer: Rule = {
  id: 'core-queue-single-consumer',
  severity: 'warn',
  kind: 'advisory',
  question: 'What happens when this consumer stops?',
  why: 'One worker takes every message. While it is down, or too slow for what arrives, messages wait: nothing moves until it is back, and what waits too long may be dropped.',
  suggestion: 'Run more than one consumer, or know how quickly more can be added when messages arrive faster than they are taken.',
  evaluate: (context) =>
    context.raise(context.nodes.filter((node) => context.isA(node, 'queue') && context.propsOf(node).consumers === 1 && takenFrom(context, node.id))),
}
