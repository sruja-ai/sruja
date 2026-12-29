import type { DatabaseAccessStanding, DatabaseAccessUnknown, DatabaseAccessViolation } from '../model/databaseAccess.ts'
import { previewDatabaseAccess } from '../model/databaseAccess.ts'
import { readDecisionBindings } from '../model/decisionBindings.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import type { UnresolvedReason } from './decisionBindingWords.ts'

/*
 * What checking a drawing against its bound decisions says (#1124). Pure: it reads the list the
 * file carries through the one reader, asks the merged evaluator of each readable record, and
 * brings the answers together. A connection the check covered is counted and a conflicting one
 * named; a connection it could not read is named with its reason; anything it could not settle as
 * a whole, or a record that does not read, is one unresolved check. Nothing here is ever a clean
 * result on the strength of nothing having been checked.
 */

/** A bound decision that could not be checked as a whole: which decision, when it can be told, and why. `at` is the record's place in a list it does not read from; `edgeId` names the connection the reason is about, when it is about one. */
export type UnresolvedCheck = { source: 'decision-binding'; decisionId?: string; at?: number; edgeId?: string; reasons: UnresolvedReason[] }

export type DecisionCheck = {
  /** The records that read. */
  records: number
  /** The connections the check covered, over every record. */
  checked: number
  /** The covered connections the permitted service makes. */
  allowed: number
  /** The covered connections any other caller makes. */
  violated: number
  /** Each conflicting connection with the stable ids a review points at. */
  violations: DatabaseAccessViolation[]
  /** The connections the check could not read, each with its decision, what that decision names, and its reason. */
  edgeUnknowns: (Omit<DatabaseAccessUnknown, 'edgeId'> & { edgeId: string; decisionId: string; serviceId: string; databaseId: string })[]
  /** What could not be settled, one entry per record that could not be checked as a whole, one per connection that could not be read, and one per record that does not read. The gate blocks on each. */
  unresolved: UnresolvedCheck[]
  /** `violated` when a conflict is proven; `unresolved` while anything is open or nothing was read; `holds` only when something was checked and nothing is open. */
  standing: DatabaseAccessStanding
}

/** Checks the drawing against every bound decision it carries, for the diagram `diagramId` names. A drawing without a binding has nothing checked and nothing unresolved. */
export function decisionCheckOf(model: Model, diagramId = '', packs?: readonly PackManifest[]): DecisionCheck {
  const { bindings, unread } = readDecisionBindings(model.decisionBindings)
  const check: DecisionCheck = {
    records: bindings.length,
    checked: 0,
    allowed: 0,
    violated: 0,
    violations: [],
    edgeUnknowns: [],
    unresolved: unread.map((one) => ({ source: 'decision-binding' as const, ...(one.decisionId === undefined ? {} : { decisionId: one.decisionId }), at: one.at, reasons: [one.reason] })),
    standing: 'unresolved',
  }
  for (const binding of bindings) {
    const preview = previewDatabaseAccess(model, diagramId, binding, packs)
    check.checked += preview.coverage.length
    check.allowed += preview.coverage.filter((one) => one.standing === 'allowed').length
    check.violations.push(...preview.violations)
    check.violated += preview.violations.length
    // A reason about a connection names it; one about a reference, or about there being nothing to check, is the record's as a whole.
    const aboutTheRecord = preview.unknowns.filter((one) => one.edgeId === undefined)
    if (aboutTheRecord.length > 0) check.unresolved.push({ source: 'decision-binding', decisionId: binding.decisionId, reasons: aboutTheRecord.map((one) => one.reason) })
    // A reason about a connection names it, and is the connection's on a card wherever the card is asked for; it is an unresolved check of the record all the same, so the gate reads it whatever the engine asks about that line.
    const aboutAConnection = preview.unknowns.filter((one): one is DatabaseAccessUnknown & { edgeId: string } => one.edgeId !== undefined)
    check.edgeUnknowns.push(...aboutAConnection.map((one) => ({ reason: one.reason, edgeId: one.edgeId, referenceId: one.referenceId, decisionId: binding.decisionId, serviceId: binding.serviceId, databaseId: binding.databaseId })))
    check.unresolved.push(...aboutAConnection.map((one) => ({ source: 'decision-binding' as const, decisionId: binding.decisionId, edgeId: one.edgeId, reasons: [one.reason] })))
  }
  const open = check.unresolved.length > 0 || check.edgeUnknowns.length > 0 || check.records === 0
  check.standing = check.violated > 0 ? 'violated' : open ? 'unresolved' : 'holds'
  return check
}
