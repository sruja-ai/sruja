import type { DatabaseAccessBinding } from '../model/databaseAccess.ts'
import type { Model } from '../model/types.ts'
import type { UnresolvedCheck } from '../rules/decisionCheck.ts'
import type { UnresolvedReason } from '../rules/decisionBindingWords.ts'
import { blockName } from '../rules/decisionBindingWords.ts'

/*
 * The sentences of a bound decision (#1124) that no rule needs as it runs: what a binding means, why a
 * check could not be settled as a whole, and the line the gate prints for one. The review fetches them
 * with the part that shows them, and the command line reads them directly, so they stay out of what
 * loads at startup.
 */

/** What a binding means, in one sentence: only the one service may reach straight into the database. */
export function bindingSentence(model: Pick<Model, 'nodes'>, binding: DatabaseAccessBinding): string {
  return `Only ${blockName(model, binding.serviceId)} may reach straight into ${blockName(model, binding.databaseId)}.`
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
