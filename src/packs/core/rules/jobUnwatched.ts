import { joined } from './joined.ts'
import type { Rule } from '../../../rules/types.ts'

/** A job in use that nobody is told about. */
export const jobUnwatched: Rule = {
  id: 'core-job-unwatched',
  severity: 'warn',
  kind: 'advisory',
  question: 'Who notices when this job does not run?',
  why: 'A job has no caller waiting on its answer, whether a clock or arriving work starts it, so a run that is late or missing can go unnoticed. A job that has quietly stopped looks the same as one with nothing to do.',
  suggestion: 'Have each run report that it finished, and tell someone when a run is missing or goes wrong.',
  evaluate: (context) =>
    context.raise(context.nodes.filter((node) => context.isA(node, 'job') && context.propsOf(node).watched !== true && joined(context, node.id))),
}
