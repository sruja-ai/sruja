import type { Rule } from '../../../rules/types.ts'

/**
 * A block that promises how much of the year it is up, and runs one copy: the promise is broken by every deploy, and by
 * every lost node for as long as it takes to notice and replace. What runs copies of a process is asked by its instances
 * or its consumers, and what keeps data by its replicas or its copies — which include the one that takes the writes.
 */
export const availabilityOnOneCopy: Rule = {
  id: 'core-availability-on-one-copy',
  severity: 'high',
  kind: 'advisory',
  question: 'How does it meet its availability target with one copy?',
  why: 'The target says how little of the year it may be down. One copy is down for every deploy, and for as long as a lost node takes to be noticed and replaced, so the minutes of a year it is allowed are spent a few deploys in.',
  suggestion: 'Run at least two copies that fail over, and check the target still holds while one of them is down.',
  evaluate: ({ nodes, propsOf, raise }) => {
    const one = nodes.filter((node) => {
      const props = propsOf(node)
      if (props.availabilityTarget == null) return false
      const copies = props.replicas ?? props.instances ?? props.copies ?? props.consumers
      return copies !== undefined && copies === 1
    })
    return raise(one)
  },
}
