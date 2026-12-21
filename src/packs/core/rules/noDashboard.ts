import { aboutValueOf, resolveAbout, safeHref } from '../../../model/about.ts'
import type { Rule } from '../../../rules/types.ts'

/**
 * Production readiness (roadmap #165): off by default, asked of a service that has no dashboard —
 * its own, its parent groups', or the diagram's default — where its health can be checked.
 */
export const noDashboard: Rule = {
  id: 'core-no-dashboard',
  severity: 'warn',
  kind: 'advisory',
  defaultOff: true,
  question: 'Where can you check this service’s health?',
  why: 'Answering “is it the service or what it calls?” needs somewhere to look. A dashboard turns a guess into a check.',
  suggestion: 'Set Dashboard under About in the block’s properties, as an http(s) link.',
  evaluate: ({ model, nodes, isA, raise }) =>
    raise(
      nodes.filter(
        (node) => isA(node, 'service') && safeHref(aboutValueOf(resolveAbout(model.nodes, model.about, node.id), 'dashboard')) === null,
      ),
    ),
}
