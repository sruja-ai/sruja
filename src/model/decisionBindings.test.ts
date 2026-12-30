import { describe, expect, it } from 'vitest'
import { addDecision } from './decisions.ts'
import { core } from '../packs/core/manifest.ts'
import { LEDGER_DB, PAYMENTS, PAYMENTS_DB, DECISION, bindingFor, paymentsDrawing, withBindings } from '../testing/decisionBindingsFixture.ts'
import { bindDecision, removeBindingRecord, unbindDecision } from './decisionBindingEdits.ts'
import { boundDecisionIds, boundElementIds, readDecisionBindings } from './decisionBindings.ts'
import { parseModel } from './validate.ts'

/*
 * The decision bindings a drawing keeps (#1124): a list at the top of the file, read through this
 * one place. What does not read stays in the file and is said here, so a check is never cleared by
 * a record this version does not understand.
 */

describe('reading the decision bindings of a diagram', () => {
  it('reads version-1 records and leaves other versions and shapes unread', () => {
    const readable = bindingFor()
    const later = bindingFor({ decisionId: 'd9', databaseId: LEDGER_DB })
    expect(readDecisionBindings([readable, { ...later, version: 2 }, 'words', { decisionId: 'd2' }, null])).toEqual({
      bindings: [readable],
      unread: [
        { at: 1, reason: 'unsupported-binding-version', version: 2 },
        { at: 2, reason: 'malformed-record' },
        { at: 3, reason: 'malformed-record' },
        { at: 4, reason: 'malformed-record' },
      ],
    })
  })

  it('keeps what it cannot read', () => {
    expect(readDecisionBindings({})).toEqual({ bindings: [], unread: [{ at: 0, reason: 'malformed-record' }] })
    expect(readDecisionBindings('x')).toEqual({ bindings: [], unread: [{ at: 0, reason: 'malformed-record' }] })
    // A null is written by hand, as a value that is not a list is: it is said, never read as "nothing to check".
    expect(readDecisionBindings(null)).toEqual({ bindings: [], unread: [{ at: 0, reason: 'malformed-record' }] })
    expect(readDecisionBindings([])).toEqual({ bindings: [], unread: [] })
    expect(readDecisionBindings(undefined)).toEqual({ bindings: [], unread: [] })
  })

  it('two records for one decision read neither, whichever comes first, and are said once', () => {
    const toLedger = bindingFor({ databaseId: LEDGER_DB })
    const expected = { bindings: [], unread: [{ at: 0, reason: 'duplicate-record', decisionId: 'd1' }] }
    expect(readDecisionBindings([bindingFor(), toLedger])).toEqual(expected)
    expect(readDecisionBindings([toLedger, bindingFor()])).toEqual(expected)
  })

  it('reserves the ids of records it cannot read too', () => {
    const future = { ...bindingFor({ decisionId: 'd9', serviceId: 'svc-x', databaseId: 'db-y' }), version: 2 }
    expect(boundElementIds(withBindings(paymentsDrawing(), [future]))).toEqual(['svc-x', 'db-y'])
  })

  it('reserves the ids of a value that is one record and not a list', () => {
    expect(boundElementIds(withBindings(paymentsDrawing(), bindingFor({ serviceId: 'svc-x', databaseId: 'db2' })))).toEqual(['svc-x', 'db2'])
    expect(boundDecisionIds(withBindings(paymentsDrawing(), bindingFor({ decisionId: 'd7' })))).toEqual(['d7'])
  })

  it('reserves the ids inside a kept record too, so wrapping a value on a bind loses nothing', () => {
    const bare = bindingFor({ decisionId: 'd2', serviceId: 'svc3', databaseId: 'db2' })
    const after = bindDecision(withBindings(paymentsDrawing(), bare), bindingFor())
    expect(boundElementIds(after)).toEqual(['svc3', PAYMENTS, 'db2', PAYMENTS_DB])
    expect(boundDecisionIds(after)).toEqual(['d2', DECISION])
    expect(addDecision(after, LEDGER_DB, { statement: 'Later.' }).decisions?.map((one) => one.id)).toEqual(['d1', 'd3'])
  })
})

describe('binding a decision', () => {
  it('replaces the record of the same decision and otherwise appends', () => {
    const drawing = paymentsDrawing()
    expect(drawing.decisionBindings).toBeUndefined()

    const once = bindDecision(drawing, bindingFor())
    expect(once.decisionBindings).toEqual([bindingFor()])

    const moved = bindDecision(once, bindingFor({ databaseId: LEDGER_DB }))
    expect(moved.decisionBindings).toEqual([bindingFor({ databaseId: LEDGER_DB })])

    const other = bindDecision(moved, bindingFor({ decisionId: 'd2' }))
    expect(other.decisionBindings).toEqual([bindingFor({ databaseId: LEDGER_DB }), bindingFor({ decisionId: 'd2' })])
    expect(drawing.decisionBindings).toBeUndefined()
  })

  it('bind keeps a value that is not a list as it was, unread, beside the new record, so nothing is lost or activated', () => {
    // A bare record written by hand never becomes a check because another decision was bound: it is kept where it cannot read.
    const after = bindDecision(withBindings(paymentsDrawing(), bindingFor()), bindingFor({ decisionId: 'd2' }))
    expect(after.decisionBindings).toEqual([{ kept: bindingFor() }, bindingFor({ decisionId: 'd2' })])
    expect(readDecisionBindings(after.decisionBindings)).toEqual({ bindings: [bindingFor({ decisionId: 'd2' })], unread: [{ at: 0, reason: 'malformed-record' }] })
    expect(bindDecision(withBindings(paymentsDrawing(), null), bindingFor()).decisionBindings).toEqual([{ kept: null }, bindingFor()])
  })

  it('bind replaces what reads for the decision and keeps a record of it that does not read', () => {
    const future = { ...bindingFor(), version: 2 }
    expect(bindDecision(withBindings(paymentsDrawing(), [future]), bindingFor({ databaseId: LEDGER_DB })).decisionBindings).toEqual([future, bindingFor({ databaseId: LEDGER_DB })])
    const malformed = { version: 1, decisionId: DECISION, databaseId: PAYMENTS_DB }
    expect(bindDecision(withBindings(paymentsDrawing(), [malformed]), bindingFor()).decisionBindings).toEqual([malformed, bindingFor()])
    const twice = [bindingFor(), bindingFor({ databaseId: LEDGER_DB })]
    expect(bindDecision(withBindings(paymentsDrawing(), twice), bindingFor()).decisionBindings).toEqual([bindingFor()])
  })

  it('unbind stops what reads for the decision and keeps a record of it that does not read', () => {
    const future = { ...bindingFor(), version: 2 }
    expect(unbindDecision(withBindings(paymentsDrawing(), [future, bindingFor()]), DECISION).decisionBindings).toEqual([future])
    const malformed = { version: 1, decisionId: DECISION, databaseId: PAYMENTS_DB }
    expect(unbindDecision(withBindings(paymentsDrawing(), [malformed, bindingFor()]), DECISION).decisionBindings).toEqual([malformed])
    expect(unbindDecision(bindDecision(paymentsDrawing(), bindingFor()), DECISION).decisionBindings).toBeUndefined()
  })

  it('a new decision never takes the id a binding names', () => {
    const drawing = withBindings(paymentsDrawing(), [bindingFor({ decisionId: 'd2' }), { ...bindingFor({ decisionId: 'd3' }), version: 2 }])
    expect(addDecision(drawing, LEDGER_DB, { statement: 'Later.' }).decisions?.map((one) => one.id)).toEqual(['d1', 'd4'])
  })

  it('removeBindingRecord takes out the record at a place and leaves the others, or a value that is not a list', () => {
    const drawing = paymentsDrawing()
    expect(removeBindingRecord(withBindings(drawing, ['words', bindingFor()]), 0).decisionBindings).toEqual([bindingFor()])
    expect('decisionBindings' in removeBindingRecord(withBindings(drawing, ['words']), 0)).toBe(false)
    expect('decisionBindings' in removeBindingRecord(withBindings(drawing, null), 0)).toBe(false)
    expect('decisionBindings' in removeBindingRecord(withBindings(drawing, {}), 0)).toBe(false)
    expect(removeBindingRecord(drawing, 0)).toBe(drawing)
  })

  it('unbind removes the record and drops an empty list', () => {
    const drawing = paymentsDrawing()
    const bound = bindDecision(drawing, bindingFor())
    const unbound = unbindDecision(bound, 'd1')
    expect('decisionBindings' in unbound).toBe(false)
    expect(unbindDecision(drawing, 'd1')).toBe(drawing)
  })

  it('boundElementIds names the service and database of every record that names them', () => {
    const future = { ...bindingFor({ decisionId: 'd9', serviceId: 'svc-x', databaseId: 'db-y' }), version: 2 }
    expect(boundElementIds(withBindings(paymentsDrawing(), [bindingFor(), future, 'words']))).toEqual([PAYMENTS, 'svc-x', PAYMENTS_DB, 'db-y'])
    expect(boundElementIds(paymentsDrawing())).toEqual([])
  })
})

describe('the decision bindings of a file', () => {
  const opened = async (file: unknown) => {
    const read = await parseModel(JSON.parse(JSON.stringify(file)), [core])
    if (!read.ok) throw new Error(read.errors.join('; '))
    return read
  }

  it('opens, keeps the list as written and says nothing about it', async () => {
    const records = [bindingFor(), { ...bindingFor({ decisionId: 'd9' }), version: 2 }, 'words']
    const read = await opened(withBindings(paymentsDrawing(), records))
    expect(read.model.decisionBindings).toEqual(records)
    expect(read.warnings.filter((warning) => /decisionBindings/i.test(warning))).toEqual([])
    // Saved again and reopened: the same list, still as written.
    const again = await opened(read.model)
    expect(again.model.decisionBindings).toEqual(records)
  })

  it('opens an older file that has no list as it did before', async () => {
    const read = await opened(paymentsDrawing())
    expect(read.model.decisionBindings).toBeUndefined()
  })
})
