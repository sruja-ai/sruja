import type { DatabaseAccessBinding } from './databaseAccess.ts'
import { isRecord } from './guards.ts'
import type { Model } from './types.ts'

/*
 * The decision bindings a drawing keeps (#1124): which one service an accepted decision permits to
 * reach straight into which one database. The list is kept exactly as the file carries it and is
 * read only through `readDecisionBindings`, so a record this version does not understand is never
 * dropped and the check it stands for is never cleared by being misunderstood. Only a person binds
 * a decision, after a preview of what it means for the drawing; an agent's patch cannot reach here.
 */

/** Why a record does not read: written for another version of the shape, not a version-1 record with three text ids, or a second record for a decision already read. */
export type UnreadBindingReason = 'unsupported-binding-version' | 'malformed-record' | 'duplicate-record'

/** A record that does not read: its place in the list and why. `version` is there when a number was written. */
export type UnreadBinding = { at: number; reason: UnreadBindingReason; version?: unknown }

/** The records that read, in the order of the list, and those that do not. */
export type BindingReading = { bindings: DatabaseAccessBinding[]; unread: UnreadBinding[] }

/**
 * Reads the list a file carries. A record reads when it is an object of version 1 whose decision,
 * service and database ids are text; a record of another version, any other shape, and a second
 * record for a decision already read come back unread, each by its place in the list. A value that
 * is not a list is one unread record at place 0. No list, or a null one, is nothing at all.
 */
export function readDecisionBindings(raw: unknown): BindingReading {
  if (raw === undefined || raw === null) return { bindings: [], unread: [] }
  if (!Array.isArray(raw)) return { bindings: [], unread: [{ at: 0, reason: 'malformed-record' }] }
  const bindings: DatabaseAccessBinding[] = []
  const unread: UnreadBinding[] = []
  const decided = new Set<string>()
  raw.forEach((record, at) => {
    const read = readBinding(record)
    if (read === undefined) {
      const otherVersion = isRecord(record) && typeof record.version === 'number' && record.version !== 1
      unread.push(otherVersion ? { at, reason: 'unsupported-binding-version', version: record.version } : { at, reason: 'malformed-record' })
      return
    }
    if (decided.has(read.decisionId)) {
      unread.push({ at, reason: 'duplicate-record' })
      return
    }
    decided.add(read.decisionId)
    bindings.push(read)
  })
  return { bindings, unread }
}

/** One record as a binding when it is a version-1 record whose three ids are text, and nothing for any other shape. Only the four fields are kept. */
function readBinding(record: unknown): DatabaseAccessBinding | undefined {
  if (!isRecord(record) || record.version !== 1) return undefined
  const { decisionId, serviceId, databaseId } = record
  if (typeof decisionId !== 'string' || typeof serviceId !== 'string' || typeof databaseId !== 'string') return undefined
  return { version: 1, decisionId, serviceId, databaseId }
}

/** The ids of the service and database blocks that readable bindings name, so nothing new takes one of them over. Empty when nothing reads. */
export function boundElementIds(model: Pick<Model, 'decisionBindings'>): string[] {
  const ids = new Set<string>()
  for (const { serviceId, databaseId } of readDecisionBindings(model.decisionBindings).bindings) {
    ids.add(serviceId)
    ids.add(databaseId)
  }
  return [...ids]
}

/**
 * Binds a decision to the service and database the binding names. Whatever the list already held
 * for that decision is replaced, read or not, and the record goes after the others. A list that is
 * not a list is replaced whole, since a person's binding is the one way forward from it.
 */
export function bindDecision(model: Model, binding: DatabaseAccessBinding): Model {
  const current = Array.isArray(model.decisionBindings) ? model.decisionBindings : []
  const records = current.filter((record) => !isRecord(record) || record.decisionId !== binding.decisionId)
  return { ...model, decisionBindings: [...records, binding] }
}

/**
 * Stops checking a decision: every record for it leaves the list, and the list itself goes when it
 * was the last one. A drawing with no record for the decision, or no list, is returned as it is.
 */
export function unbindDecision(model: Model, decisionId: string): Model {
  const raw = model.decisionBindings
  if (!Array.isArray(raw)) return model
  const records = raw.filter((record) => !isRecord(record) || record.decisionId !== decisionId)
  if (records.length === raw.length) return model
  if (records.length > 0) return { ...model, decisionBindings: records }
  const { decisionBindings: _gone, ...rest } = model
  return rest
}
