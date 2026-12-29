// The small public drawing of #1124: one accepted decision about who may reach into one database.
import type { DatabaseAccessBinding } from '../model/databaseAccess.ts'
import { addDecision } from '../model/decisions.ts'
import type { Model, ModelEdge } from '../model/types.ts'
import { edge, model, node } from './fixtures.ts'

/*
 * Payments and Reporting are services; Payments DB and Ledger DB are databases. The decision d1,
 * "Only Payments may directly access the Payments DB.", is recorded on the database it guards, as a
 * lead records it, so its id is the `d1` a binding names. The drawing comes without a binding: each
 * test adds the records it reads.
 */

export const PAYMENTS = 'svc-payments'
export const PAYMENTS_DB = 'db-payments'
export const REPORTING = 'svc-reporting'
export const LEDGER_DB = 'db-ledger'

/** The id the first decision of a drawing is given. */
export const DECISION = 'd1'

/** A named block: the ids are what a binding names, the names are what a person reads. */
function named(id: string, type: string, name: string) {
  return { ...node(id, type), name }
}

/** The drawing with its decision, the connections given, and no binding. `over` replaces top-level fields. */
export function paymentsDrawing(edges: ModelEdge[] = [], over: Partial<Model> = {}): Model {
  const blocks = [named(PAYMENTS, 'service', 'Payments'), named(PAYMENTS_DB, 'database', 'Payments DB'), named(REPORTING, 'service', 'Reporting'), named(LEDGER_DB, 'database', 'Ledger DB')]
  const decided = addDecision(model(blocks, edges), PAYMENTS_DB, { statement: 'Only Payments may directly access the Payments DB.' })
  return { ...decided, ...over }
}

/** The binding of decision d1 to Payments and Payments DB, with the fields `over` replaces. */
export function bindingFor(over: Partial<DatabaseAccessBinding> = {}): DatabaseAccessBinding {
  return { version: 1, decisionId: DECISION, serviceId: PAYMENTS, databaseId: PAYMENTS_DB, ...over }
}

/** The drawing with its list of decision bindings, exactly as a file would carry it — a value that is not a list included, for what does not read. */
export function withBindings(drawing: Model, records: unknown): Model {
  return { ...drawing, decisionBindings: records }
}

/** A direct data access into a database: `interaction` is one of reads, writes or read-write. */
export function access(from: string, to: string, interaction: 'reads' | 'writes' | 'read-write', id = `${from}->${to}`) {
  return edge(from, to, { interaction }, id)
}
