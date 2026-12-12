import type { Rule } from '../../../rules/types.ts'

/** A database with a single replica. */
export const dbNoReplica: Rule = {
  id: 'core-db-no-replica',
  severity: 'high',
  question: 'What happens if the primary fails?',
  why: 'A single-replica database has nothing to fail over to. A failure means downtime until it recovers, and a damaged disk can mean lost data.',
  suggestion: 'Add at least one replica, and be clear whether it is a failover target, a read replica or only a backup.',
  evaluate: ({ nodes, propsOf, isA, raise }) =>
    raise(nodes.filter((node) => isA(node, 'database') && propsOf(node).replicas === 1)),
}
