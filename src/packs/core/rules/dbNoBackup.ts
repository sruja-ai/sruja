import type { Rule } from '../../../rules/types.ts'

/**
 * A database that is not said to have backups, so there is nothing to come back to after a mistake. One that can be
 * made again from other data is not asked: it comes back by being made again.
 */
export const dbNoBackup: Rule = {
  id: 'core-db-no-backup',
  severity: 'warn',
  kind: 'advisory',
  question: 'How is this database brought back after a mistake?',
  why: 'Every replica keeps every change, including a bad one: a deleted table or a wrong update reaches each of them at once. Only a copy from before the mistake undoes it.',
  suggestion: 'Take backups on a schedule, keep them for longer than it takes to notice a mistake, and try restoring one.',
  evaluate: ({ nodes, propsOf, isA, raise }) => raise(nodes.filter((node) => isA(node, 'database') && propsOf(node).backups !== true && propsOf(node).stateful !== false)),
}
