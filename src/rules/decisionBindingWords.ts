import type { DatabaseAccessUnknownReason, DatabaseAccessViolation } from '../model/databaseAccess.ts'
import type { UnreadBindingReason } from '../model/decisionBindings.ts'
import type { Model } from '../model/types.ts'

/*
 * The words a rule needs as it runs (#1124), kept small because they load with the rules at startup: how
 * a block is named when two share a name, why a conflicting connection is asked about, and why one the
 * check could not read is. The sentences of a check that could not be settled as a whole, which the
 * review and the command line say and no rule does, live in `io/decisionBindingSentences.ts`.
 */

/** A reason a bound decision could not be checked as a whole: the evaluator's, or one of the reader's for a record that does not read. */
export type UnresolvedReason = DatabaseAccessUnknownReason | UnreadBindingReason

/** The name of a block, with its id beside it when another block carries the same name; or its id alone when the block is no longer in the drawing. */
export function blockName(model: Pick<Model, 'nodes'>, id: string): string {
  const node = model.nodes.find((one) => one.id === id)
  if (node === undefined) return id
  return model.nodes.filter((one) => one.name === node.name).length > 1 ? `${node.name} (${node.id})` : node.name
}

/** Why a conflicting connection is asked about: the decision, whom it permits, and the caller this connection has. */
export function violationWhy(model: Pick<Model, 'nodes'>, violation: DatabaseAccessViolation): string {
  const permitted = blockName(model, violation.serviceId)
  const database = blockName(model, violation.databaseId)
  return `Decision ${violation.decisionId} permits only ${permitted} to reach straight into ${database}; this connection is from ${blockName(model, violation.callerId)}.`
}

const CONNECTION_REASONS: Partial<Record<DatabaseAccessUnknownReason, string>> = {
  'direction-ambiguous': 'the connection takes from the database, so who reaches whose data is not settled',
  'connection-unclassified': 'the connection does not say whether it reaches the data',
  'caller-not-found': 'the connection starts from a block that is not in this drawing',
  'edge-id-duplicated': 'two connections share an id, so the check cannot say which one it means',
}

/** Why a connection into the database could not be read, as a clause to follow a comma; a reason no rule asks about reads as a generic one. */
export function connectionUnknownClause(reason: DatabaseAccessUnknownReason): string {
  return CONNECTION_REASONS[reason] ?? 'the check could not read this connection'
}
