import { joined } from './joined.ts'
import type { Rule } from '../../../rules/types.ts'

/** A job in use whose run cannot be started again. */
export const jobNotRestartable: Rule = {
  id: 'core-job-not-restartable',
  severity: 'warn',
  kind: 'advisory',
  question: 'What happens if this job stops halfway?',
  why: 'A run that cannot be started again leaves its work unfinished when its node is lost or its process is killed. What it had written by then may be half done.',
  suggestion: 'Make a run safe to start again, from where it stopped or from the beginning, and say so here.',
  evaluate: (context) =>
    context.raise(
      context.nodes.filter((node) => context.isA(node, 'job') && context.propsOf(node).restartable !== true && joined(context, node.id)),
    ),
}
