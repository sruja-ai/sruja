import { takenFrom } from './takenFrom.ts'
import type { Rule } from '../../../rules/types.ts'

/** A queue that is taken from, with nowhere to put the messages that keep failing. */
export const queueNoDeadLetter: Rule = {
  id: 'core-queue-no-dead-letter',
  severity: 'warn',
  kind: 'advisory',
  question: 'What happens to a message that keeps failing?',
  why: 'A message that cannot be processed is delivered again and again. It can hold up the messages behind it, and when its retries run out it is gone, with nothing left to show what it was.',
  suggestion: 'Move messages that fail too often to a dead-letter queue, and say who looks there.',
  evaluate: (context) =>
    context.raise(
      // An event log keeps what happened and a reader that fails stays where it is, reading again: the question of
      // messages that keep failing is not asked of it (spec 11).
      context.nodes.filter((node) => context.isA(node, 'queue') && !context.isA(node, 'eventLog') && context.propsOf(node).deadLetter !== true && takenFrom(context, node.id)),
    ),
}
