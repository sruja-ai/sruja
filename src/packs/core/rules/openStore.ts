import type { Rule } from '../../../rules/types.ts'

/**
 * A store that says anyone may call it. A store takes what it is given and keeps it, so a store open to anyone takes
 * whatever a stranger sends. Where the writes are meant to come only from the system, the store says so.
 */
export const openStore: Rule = {
  id: 'core-open-store',
  severity: 'high',
  kind: 'advisory',
  question: 'What stops anyone writing to this store?',
  why: 'This store says anyone may call it, and a store takes what it is given and keeps it: a stranger can write to it as the system does, and read whatever is there.',
  suggestion: 'Say who may call it again — a store is usually set to the system only — and keep the writes behind something that checks.',
  evaluate: ({ nodes, edges, isA, propsOf, raise }) => {
    const joined = (node: { id: string }) => edges.some((edge) => edge.from === node.id || edge.to === node.id)
    return raise(nodes.filter((node) => (isA(node, 'database') || isA(node, 'fileStore') || isA(node, 'cache') || isA(node, 'queue')) && propsOf(node).access === 'open' && joined(node)))
  },
}
