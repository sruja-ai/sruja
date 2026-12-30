import type { DatabaseAccessBinding } from './databaseAccess.ts'
import { bindingOfRecord } from './decisionBindings.ts'
import type { Model } from './types.ts'

/*
 * The three ways a person changes the decision bindings of a drawing (#1124), each one lasting change
 * through the store: bind a decision as confirmed, stop checking one, and take out a record that does
 * not read. A record this version cannot read is never dropped by the first two: what it says may be
 * more than this version knows, and it has its own way out.
 */

/** Whether a record reads as a binding of a decision. A record of another version or shape for that decision does not, and is neither replaced nor stopped with it. */
function readsAsDecision(record: unknown, decisionId: string): boolean {
  return bindingOfRecord(record)?.decisionId === decisionId
}

/**
 * Binds a decision to the service and database the binding names, as a person confirmed it. The records
 * that read as bindings of the same decision are replaced; one of another version or shape for it stays,
 * since it may say more than this version reads. A value that is not a list is kept beside the new record
 * inside one that cannot read (`{ "kept": … }`), so a record written by hand is never made a check by
 * another decision being bound, and never lost.
 */
export function bindDecision(model: Model, binding: DatabaseAccessBinding): Model {
  const raw = model.decisionBindings
  const kept = Array.isArray(raw)
    ? raw.filter((record) => !readsAsDecision(record, binding.decisionId))
    : raw === undefined
      ? []
      : [{ kept: raw }]
  return { ...model, decisionBindings: [...kept, binding] }
}

/**
 * Stops checking a decision: the records that read as its binding leave the list, and the list itself
 * goes when it was the last one. A record of another version or shape for the decision stays, and is
 * said where it is read, since stopping a check changes nothing else. A drawing with no such record is
 * returned as it is.
 */
export function unbindDecision(model: Model, decisionId: string): Model {
  const raw = model.decisionBindings
  if (!Array.isArray(raw)) return model
  return withRecords(model, raw.filter((record) => !readsAsDecision(record, decisionId)), raw)
}

/**
 * Takes out the record at a place in the list, for one that does not read and names no decision a
 * person could act on; a value that is not a list is that one record, at place 0. The list goes when
 * it was the last one. A place the list does not have, or no list, returns the drawing as it is.
 */
export function removeBindingRecord(model: Model, at: number): Model {
  const raw = model.decisionBindings
  if (raw === undefined || !Number.isInteger(at) || at < 0) return model
  if (!Array.isArray(raw)) {
    if (at !== 0) return model
    const { decisionBindings: _gone, ...rest } = model
    return rest
  }
  if (at >= raw.length) return model
  return withRecords(model, raw.filter((_, index) => index !== at), raw)
}

/** The drawing with `records` as its list, or with no list when none are left. */
function withRecords(model: Model, records: unknown[], before: unknown[]): Model {
  if (records.length === before.length) return model
  if (records.length > 0) return { ...model, decisionBindings: records }
  const { decisionBindings: _gone, ...rest } = model
  return rest
}
