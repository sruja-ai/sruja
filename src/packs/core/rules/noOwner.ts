import type { Rule } from '../../../rules/types.ts'

/**
 * Gentle ownership check (spec 19, N.5): off by default and switched on in the Packs menu.
 * Asks of any service, job, or data store that has no owner under About.
 */
export const noOwner: Rule = {
  id: 'core-no-owner',
  severity: 'warn',
  defaultOff: true,
  question: 'Who owns this service?',
  why: 'When something breaks, alerts fire, or a dependency changes, nobody knows which team is responsible or where the runbook lives.',
  suggestion: 'Set Owner under About in the block’s properties.',
  evaluate: ({ nodes, isA, isTagged, raise }) =>
    raise(
      nodes.filter(
        (node) =>
          (isA(node, 'service') || isA(node, 'job') || isTagged(node, 'stores-data')) &&
          !node.about?.owner?.trim(),
      ),
    ),
}
