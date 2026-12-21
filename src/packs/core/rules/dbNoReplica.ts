import type { Rule } from '../../../rules/types.ts'

/**
 * A database with a single replica. One that can be made again from other data is asked gently: its loss costs the
 * time to make it, not data.
 */
export const dbNoReplica: Rule = {
  id: 'core-db-no-replica',
  severity: 'high',
  kind: 'advisory',
  question: 'What happens if the primary fails?',
  why: 'A single-replica database has nothing to fail over to. A failure means downtime until it recovers, and a damaged disk can mean lost data.',
  suggestion: 'Add at least one replica, and be clear whether it is a failover target, a read replica or only a backup.',
  evaluate: ({ nodes, propsOf, isA, raise }) => {
    const one = nodes.filter((node) => isA(node, 'database') && propsOf(node).replicas === 1)
    return [
      ...raise(one.filter((node) => propsOf(node).stateful !== false)),
      ...raise(
        one.filter((node) => propsOf(node).stateful === false),
        {
          severity: 'warn',
          why: 'A single-replica database has nothing to fail over to. Until it is made again from what it was built from, whatever depends on it goes without it.',
          suggestion: 'Add a replica, or be sure it can be made again quickly enough that going without it for that long is acceptable.',
        },
      ),
    ]
  },
}
