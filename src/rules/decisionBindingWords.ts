import type { DatabaseAccessUnknownReason } from '../model/databaseAccess.ts'
import type { DatabaseAccessBinding, DatabaseAccessViolation } from '../model/databaseAccess.ts'
import type { UnreadBindingReason } from '../model/decisionBindings.ts'
import type { Model } from '../model/types.ts'
import type { UnresolvedCheck } from './decisionCheck.ts'

/*
 * The words of a bound decision (#1124), shared by the review, the setup on the decision and the
 * command line, so each says the same thing the same way. They name blocks as a person reads them,
 * and an id only where the block is gone and there is nothing else to call it.
 */

/** A reason a bound decision could not be checked as a whole: the evaluator's, or one of the reader's for a record that does not read. */
export type UnresolvedReason = DatabaseAccessUnknownReason | UnreadBindingReason

/** The name of a block, with its id beside it when another block carries the same name; or its id alone when the block is no longer in the drawing. */
export function blockName(model: Pick<Model, 'nodes'>, id: string): string {
  const node = model.nodes.find((one) => one.id === id)
  if (node === undefined) return id
  return model.nodes.filter((one) => one.name === node.name).length > 1 ? `${node.name} (${node.id})` : node.name
}

/** What a binding means, in one sentence: only the one service may reach straight into the database. */
export function bindingSentence(model: Pick<Model, 'nodes'>, binding: DatabaseAccessBinding): string {
  return `Only ${blockName(model, binding.serviceId)} may reach straight into ${blockName(model, binding.databaseId)}.`
}

/** Why a conflicting connection is asked about: the decision, whom it permits, and the caller this connection has. */
export function violationWhy(model: Pick<Model, 'nodes'>, violation: DatabaseAccessViolation): string {
  const permitted = blockName(model, violation.serviceId)
  const database = blockName(model, violation.databaseId)
  return `Decision ${violation.decisionId} permits only ${permitted} to reach straight into ${database}; this connection is from ${blockName(model, violation.callerId)}.`
}

const REASONS: Record<UnresolvedReason, string> = {
  'unsupported-binding-version': 'This binding was written for a newer version of Sruja, so it cannot be checked here. It is kept as written.',
  'malformed-record': 'This record is not a binding this version can read. It is kept as written.',
  'duplicate-record': 'Two records bind the same decision, so neither is checked.',
  'same-service-and-database': 'The binding names one block as both the service and the database.',
  'decision-not-found': 'The decision it names is not in this drawing.',
  'decision-duplicated': 'Two decisions carry the id it names.',
  'decision-not-accepted': 'The decision it names is no longer accepted.',
  'decision-superseded': 'The decision was superseded. Bind the decision that replaced it, or stop this check.',
  'service-not-found': 'The permitted service is not in this drawing.',
  'database-not-found': 'The database is not in this drawing.',
  'unsupported-service-type': 'The permitted service is not a kind of service.',
  'unsupported-database-type': 'The database is not a kind of database.',
  'node-duplicated': 'Two blocks carry an id it names.',
  'edge-id-blank': 'A connection into the database has no id, so it cannot be named.',
  'edge-id-duplicated': 'Two connections share an id, so the check cannot say which one it means.',
  'connection-unclassified': 'The connection does not say whether it reaches the data.',
  'direction-ambiguous': 'The connection takes from the database, so who reaches whose data is not settled.',
  'caller-not-found': 'The connection starts from a block that is not in this drawing.',
  'no-applicable-access': 'No connection reaches straight into the database, so there is nothing to check yet.',
}

/** Why one part of a bound decision could not be checked, in a sentence a person can act on. */
export function unknownReasonSentence(reason: UnresolvedReason): string {
  return REASONS[reason]
}

/** One unresolved decision check as a line: which decision or record, and why in a sentence. The review and the command line both say it this way. */
export function unresolvedLine(check: UnresolvedCheck): string {
  const where = check.decisionId !== undefined ? `decision ${check.decisionId}` : `record ${check.at ?? 0}`
  return `unresolved decision check: ${where} · ${check.reasons.map(unknownReasonSentence).join(' ')}`
}
