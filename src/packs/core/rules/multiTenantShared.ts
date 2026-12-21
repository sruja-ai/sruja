import { interactionOf } from '../../../model/connections.ts'
import type { Rule } from '../../../rules/types.ts'

/** The lines that set down data, as dualWrite reads them. */
const WRITING = ['writes', 'read-write']

/**
 * A store drawn for many tenants, written by more than one service: whatever one tenant writes, another may read unless
 * something keeps the tenants apart. Where one service alone writes it, the drawing says nothing of tenants' data
 * meeting, and nothing is asked.
 */
export const multiTenantShared: Rule = {
  id: 'core-multi-tenant-shared',
  severity: 'high',
  kind: 'advisory',
  question: 'How does one tenant\u2019s data stay apart from another\u2019s?',
  why: 'This store is drawn for many tenants, and more than one service writes it. Without something that keeps tenants apart, whatever one tenant writes is there for another to read, and a mistake of theirs is a leak of yours.',
  suggestion: 'Say how entries are kept apart per tenant: a tenant key on everything that is stored, partitions per tenant, or a store per tenant.',
  evaluate: ({ nodes, edges, isA, propsOf, raise }) => {
    const writersOf = (store: { id: string }) => [...new Set(edges.filter((edge) => edge.to === store.id && WRITING.includes(interactionOf(edge))).map((edge) => edge.from))]
    return raise(nodes.filter((store) => (isA(store, 'database') || isA(store, 'fileStore') || isA(store, 'cache')) && propsOf(store).tenancy === 'multi-tenant' && writersOf(store).length >= 2))
  },
}
