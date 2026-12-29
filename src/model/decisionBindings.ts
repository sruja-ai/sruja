import type { DatabaseAccessBinding } from './databaseAccess.ts'
import { isRecord, isText } from './guards.ts'
import type { Model } from './types.ts'

/*
 * The decision bindings a drawing keeps (#1124): which one service an accepted decision permits to
 * reach straight into which one database. The list is kept exactly as the file carries it and is
 * read only through `readDecisionBindings`, so a record this version does not understand is never
 * dropped and the check it stands for is never cleared by being misunderstood. Only a person binds
 * a decision, after a preview of what it means for the drawing; an agent's patch cannot reach here.
 */

/** Why a record does not read: written for another version of the shape, not a version-1 record with three text ids, or one of two or more records for one decision. */
export type UnreadBindingReason = 'unsupported-binding-version' | 'malformed-record' | 'duplicate-record'

/** A record that does not read: its place in the list and why. `version` is there when a number was written. */
export type UnreadBinding = { at: number; reason: UnreadBindingReason; version?: unknown }

/** The records that read, in the order of the list, and those that do not. */
export type BindingReading = { bindings: DatabaseAccessBinding[]; unread: UnreadBinding[] }

/**
 * Reads the list a file carries. A record reads when it is an object of version 1 whose decision,
 * service and database ids are text, and no other record names the same decision: two records for one
 * decision would make the check depend on their order, so neither reads. A record of another version
 * and any other shape comes back unread, each by its place in the list. A value that is not a list,
 * a null included, is one unread record at place 0: a person wrote it, so it is said and never read as
 * nothing to check. No list at all is nothing.
 */
export function readDecisionBindings(raw: unknown): BindingReading {
  if (raw === undefined) return { bindings: [], unread: [] }
  if (!Array.isArray(raw)) return { bindings: [], unread: [{ at: 0, reason: 'malformed-record' }] }
  const read = raw.map((record, at) => ({ at, binding: readBinding(record), record }))
  const named = new Map<string, number>()
  for (const { binding } of read) if (binding !== undefined) named.set(binding.decisionId, (named.get(binding.decisionId) ?? 0) + 1)
  const bindings: DatabaseAccessBinding[] = []
  const unread: UnreadBinding[] = []
  for (const { at, binding, record } of read) {
    if (binding !== undefined && (named.get(binding.decisionId) ?? 0) > 1) {
      unread.push({ at, reason: 'duplicate-record' })
      continue
    }
    if (binding === undefined) {
      const otherVersion = isRecord(record) && typeof record.version === 'number' && record.version !== 1
      unread.push(otherVersion ? { at, reason: 'unsupported-binding-version', version: record.version } : { at, reason: 'malformed-record' })
      continue
    }
    bindings.push(binding)
  }
  return { bindings, unread }
}

/** One record as a binding when it is a version-1 record whose three ids are text, and nothing for any other shape. Only the four fields are kept. */
function readBinding(record: unknown): DatabaseAccessBinding | undefined {
  if (!isRecord(record) || record.version !== 1) return undefined
  const { decisionId, serviceId, databaseId } = record
  if (typeof decisionId !== 'string' || typeof serviceId !== 'string' || typeof databaseId !== 'string') return undefined
  return { version: 1, decisionId, serviceId, databaseId }
}

/** The text a record carries in one field, whatever its version or shape, since even a record this version cannot check still names what it names. */
function textOf(records: unknown, field: 'decisionId' | 'serviceId' | 'databaseId'): string[] {
  return Array.isArray(records) ? records.flatMap((record) => (isRecord(record) && isText(record[field]) ? [record[field]] : [])) : []
}

/**
 * The ids of the service and database blocks that any record names, read or not, so nothing new takes
 * one of them over: a record of a newer version still names its blocks, and must find them when it reads.
 */
export function boundElementIds(model: Pick<Model, 'decisionBindings'>): string[] {
  const ids = new Set<string>()
  for (const id of [...textOf(model.decisionBindings, 'serviceId'), ...textOf(model.decisionBindings, 'databaseId')]) ids.add(id)
  return [...ids]
}

/** The ids of the decisions that any record names, read or not, so a new decision never takes one and takes the record over with it. */
export function boundDecisionIds(model: Pick<Model, 'decisionBindings'>): string[] {
  return textOf(model.decisionBindings, 'decisionId')
}

/**
 * Binds a decision to the service and database the binding names. Whatever the list already held
 * for that decision is replaced, read or not, and the record goes after the others. A value that is
 * not a list stays as a record of its own before the new one, so nothing a person wrote is lost.
 */
export function bindDecision(model: Model, binding: DatabaseAccessBinding): Model {
  const raw = model.decisionBindings
  const kept = Array.isArray(raw) ? raw.filter((record) => !isRecord(record) || record.decisionId !== binding.decisionId) : raw === undefined ? [] : [raw]
  return { ...model, decisionBindings: [...kept, binding] }
}

/**
 * Stops checking a decision: every record for it leaves the list, read or not, and the list itself
 * goes when it was the last one. A drawing with no record for the decision, or no list, is returned
 * as it is.
 */
export function unbindDecision(model: Model, decisionId: string): Model {
  const raw = model.decisionBindings
  if (!Array.isArray(raw)) return model
  return withRecords(model, raw.filter((record) => !isRecord(record) || record.decisionId !== decisionId), raw)
}

/**
 * Takes out the record at a place in the list, for one that does not read and names no decision a
 * person could act on. The list goes when it was the last one. A place the list does not have, or no
 * list, returns the drawing as it is.
 */
export function removeBindingRecord(model: Model, at: number): Model {
  const raw = model.decisionBindings
  if (!Array.isArray(raw) || !Number.isInteger(at) || at < 0 || at >= raw.length) return model
  return withRecords(model, raw.filter((_, index) => index !== at), raw)
}

/** The drawing with `records` as its list, or with no list when none are left and some were there. */
function withRecords(model: Model, records: unknown[], before: unknown[]): Model {
  if (records.length === before.length) return model
  if (records.length > 0) return { ...model, decisionBindings: records }
  const { decisionBindings: _gone, ...rest } = model
  return rest
}
