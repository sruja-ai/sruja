import { aboutValueOf, resolveAbout, safeHref } from '../../../model/about.ts'
import type { Rule } from '../../../rules/types.ts'

/**
 * Production readiness (roadmap #165): off by default, asked of a service or a job that has no
 * runbook — its own, its parent groups', or the diagram's default — that opens safely.
 */
export const noRunbook: Rule = {
  id: 'core-no-runbook',
  severity: 'warn',
  kind: 'advisory',
  defaultOff: true,
  question: 'Where is the runbook?',
  why: 'When this breaks, whoever is paged needs the steps to check and to recover. A link a browser cannot open does not help them.',
  suggestion: 'Set Runbook under About in the block’s properties, as an http(s) link.',
  evaluate: ({ model, nodes, isA, raise }) =>
    raise(
      nodes.filter(
        (node) =>
          (isA(node, 'service') || isA(node, 'job')) &&
          safeHref(aboutValueOf(resolveAbout(model.nodes, model.about, node.id), 'runbook')) === null,
      ),
    ),
}
