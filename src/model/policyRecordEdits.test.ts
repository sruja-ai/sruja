import { describe, expect, it } from 'vitest'
import { decision, evidence, ledgerModel, proposed } from '../testing/policyRecords.ts'
import { addPolicyRecord, keepsRecordList, removePolicyRecord } from './policyRecordEdits.ts'
import type { Model } from './types.ts'

const unreadable = { id: 'later', kind: 'decision', policy: 'access', check: 'readers', target: 'ledger', note: 'from a newer version' }
const holding = (policyRecords: unknown): Model => ({ ...ledgerModel(), policyRecords })

describe('adding and removing a policy record', () => {
  it('adds a record at the end and leaves every other entry as it was, also one that does not read', () => {
    const kept = [unreadable, 'text', proposed({ id: 'p1' })]
    const next = addPolicyRecord(holding(kept), evidence({ id: 'new' }))

    expect(next.policyRecords).toEqual([...kept, evidence({ id: 'new' })])
    kept.forEach((entry, at) => expect((next.policyRecords as unknown[])[at]).toBe(entry))
    expect(addPolicyRecord(ledgerModel(), evidence()).policyRecords).toEqual([evidence()])
  })

  it('adds nothing under an id the list has, since records that share one are not used', () => {
    const before = holding([{ ...unreadable, id: 'r1' }])
    expect(addPolicyRecord(before, evidence({ id: 'r1' }))).toBe(before)
  })

  it('writes nothing over a value that is not a list', () => {
    const before = holding({ note: 'not a list' })
    expect(keepsRecordList(before)).toBe(false)
    expect(addPolicyRecord(before, evidence())).toBe(before)
    expect(removePolicyRecord(before, 'r1')).toEqual({ model: before, at: -1 })
    expect([keepsRecordList(ledgerModel()), keepsRecordList(holding([]))]).toEqual([true, true])
  })

  it('removes one record that reads, and puts it back where it was, since the order can decide which decision is the latest', () => {
    const records = [decision({ id: 'd1' }), unreadable, decision({ id: 'd2' })]
    const before = holding(records)
    const { model, at } = removePolicyRecord(before, 'd1')

    expect(model.policyRecords).toEqual([unreadable, records[2]])
    expect(addPolicyRecord(model, decision({ id: 'd1' }), at).policyRecords).toEqual(records)
  })

  it('does not remove an entry that does not read, whatever id it is asked for', () => {
    const twice = holding([evidence({ id: 'r1' }), evidence({ id: 'r1', by: 'Ravi' }), unreadable])
    expect(removePolicyRecord(twice, 'r1').model).toBe(twice)
    expect(removePolicyRecord(twice, 'later').model).toBe(twice)
  })

  it('says nothing of records once the last one is gone', () => {
    expect(removePolicyRecord(holding([evidence()]), 'r1').model).not.toHaveProperty('policyRecords')
  })
})
