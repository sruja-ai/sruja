import { interactionOf } from '../../../model/connections.ts'
import type { Rule } from '../../../rules/types.ts'

/** The lines that set down data, as dualWrite reads them. */
const WRITING = ['writes', 'read-write']

/**
 * A store written by more than one service, with its tenancy still unsaid: whether their data is held apart per tenant
 * decides what each writer may read, and what a leak takes. A gentle question, while the decision is open.
 */
export const tenancyUnsaidWhereShared: Rule = {
  id: 'core-tenancy-unsaid',
  severity: 'warn',
  kind: 'advisory',
  question: 'Is this store for one tenant or many?',
  why: 'More than one service writes this store. Whether their data is kept apart per tenant decides what each of them may read, and how much a mistake of one tenant\u2019s takes.',
  suggestion: 'Say the tenancy of this store, under Tenancy. Put the question aside if the store is shared and holds nothing of any tenant\u2019s.',
  evaluate: ({ nodes, edges, isA, propsOf, raise }) => {
    const shared = nodes.filter((store) => (isA(store, 'database') || isA(store, 'fileStore') || isA(store, 'cache')) && [...new Set(edges.filter((edge) => edge.to === store.id && WRITING.includes(interactionOf(edge))).map((edge) => edge.from))].length >= 2)
    return raise(shared.filter((store) => {
      const said = propsOf(store).tenancy
      return said === undefined || said === ''
    }))
  },
}
