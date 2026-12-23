import { describe, expect, it } from 'vitest'
import { draftOf, newCheck, newPart, readDraft, withControlField } from './policyDraft.ts'
import { idProblem } from '../model/appliedPolicies.ts'
import type { Condition } from '../rules/conditions.ts'
import type { CheckControl } from '../rules/policyControl.ts'
import type { Policy } from '../rules/policyFormat.ts'
import type { ConditionRule } from '../rules/types.ts'

const rule = { id: 'owner', question: 'Who owns it?', why: 'We need a contact.', severity: 'warn' as const, appliesTo: ['database'], extra: 42 }
const original = { schemaVersion: 1 as const, id: 'team', name: 'Team', version: '1', maintainer: '', description: '', future: { key: true }, turnsOff: ['unknown'], rules: [rule] }

describe('policy drafts', () => {
  it('round trips simple conditions, types and unknown fields through JSON', () => {
    const parts = [{ prop: 'owner', isEmpty: false }, { prop: 'copies', gt: 2 }, { prop: 'enabled', eq: true }, { prop: 'code', ne: '01' }]
    for (const when of [undefined, ...parts, { all: parts }, { any: parts }]) {
      const policy = { ...original, rules: [{ ...rule, when }] }
      const draft = draftOf('team', policy)
      expect(draft.rules[0]?.mode).not.toBe('kept')
      expect(JSON.parse(JSON.stringify(readDraft(draft, []).policy))).toEqual(policy)
    }
  })

  it('retains a whole expression if even one part cannot be shown', () => {
    const conditions: Condition[] = [{ not: { prop: 'x', isSet: true } }, { all: [{ prop: 'a', eq: 1 }, { hasIncoming: true }] }, { prop: 'b', gt: 1, lt: 3 }, { any: [] }]
    for (const when of conditions) {
      const policy = { ...original, rules: [{ ...rule, when }] }
      const draft = draftOf('copy', policy)
      expect(draft.rules[0]?.mode).toBe('kept')
      expect(readDraft({ ...draft, name: 'New' }, []).policy).toStrictEqual({ ...policy, id: 'copy', name: 'New' })
    }
  })

  it('says at the field when a diagram would not take an id', () => {
    const draft = draftOf('team rules', { ...original, rules: [{ ...rule, id: 'who owns it' }] })
    expect(readDraft(draft, []).problems).toEqual({ id: expect.stringContaining('may hold only'), 'rules[0].id': expect.stringContaining('may hold only') })
  })

  it('reports form and reader problems at their controls', () => {
    const draft = draftOf('team')
    const first = draft.rules[0]!
    first.mode = 'all'
    first.parts = [{ ...newPart(), operator: 'gt', type: 'number', value: '1e999' }]
    draft.rules.push(first)
    const { policy, problems } = readDraft(draft, [original])
    expect(policy).toBeUndefined()
    expect(problems.id).toContain('built-in')
    expect(problems['rules[1].id']).toContain('already used')
    expect(Object.keys(problems)).toEqual(expect.arrayContaining(['name', 'rules[0].question', 'rules[0].why', 'rules[0].part0.prop', 'rules[0].part0.value']))
  })

  it('gives a new check an id no earlier check had, and one a diagram takes', () => {
    const ids = Array.from({ length: 50 }, () => newCheck().rule.id)
    expect(new Set(ids).size).toBe(50)
    for (const id of ids) expect(idProblem(id), id).toBeNull()
  })
})

const control = { source: 'Internal access standard', sourceVersion: '4.2', scope: 'Every store', owner: 'Security team', evidence: 'The access list', reviewBy: '2027-02-28' }
const bare: ConditionRule = { ...rule }

describe('the control of a check in the editor', () => {
  it('keeps the control a policy wrote, and whatever else it holds, through the editor', () => {
    const written = { ...original, rules: [{ ...rule, control: { ...control, internalId: 'c-1' } }] }
    const draft = draftOf('team', written)
    expect(draft.rules[0]?.rule.control).toStrictEqual({ ...control, internalId: 'c-1' })
    expect(JSON.parse(JSON.stringify(readDraft(draft, []).policy))).toEqual(written)
  })

  it('shows what a control written wrong says, at its fields, and drops none of it', () => {
    // A diagram may hold a policy whose control was written wrong: the file reader does not check it there.
    const written = { owner: 'x'.repeat(501), sourceVersion: 4.2, reviewBy: '2027-02-30', scope: ['ledger'], evidence: null, internalId: 'c-1' }
    const draft = draftOf('team', { ...original, rules: [{ ...rule, control: written }] } as unknown as Policy)

    expect(draft.rules[0]?.rule.control).toStrictEqual({ owner: 'x'.repeat(501), sourceVersion: '4.2', reviewBy: '2027-02-30', scope: '["ledger"]', internalId: 'c-1' })
    const { policy, problems } = readDraft(draft, [])
    expect(policy).toBeUndefined()
    expect(problems).toEqual({
      'rules[0].control.owner': 'must be at most 500 characters',
      'rules[0].control.reviewBy': 'must be a calendar date written YYYY-MM-DD',
    })
    expect(draftOf('team').rules[0]?.rule).not.toHaveProperty('control')
  })

  it.each([
    ['Internal access standard', { source: 'Internal access standard' }],
    [['a', 'b'], { source: '["a","b"]' }],
    [null, undefined],
    [' ', undefined],
  ])('shows a control that is not an object, %j, as its source', (written, shown) => {
    const draft = draftOf('team', { ...original, rules: [{ ...rule, control: written }] } as unknown as Policy)
    expect(draft.rules[0]?.rule.control).toStrictEqual(shown)
    expect(readDraft(draft, []).problems).toEqual({})
  })

  it('sets one field, leaves the others, and leaves nothing behind once the last is emptied', () => {
    const owned = withControlField(bare, 'owner', 'Ada')
    expect(owned.control).toStrictEqual({ owner: 'Ada' })
    const sourced = withControlField(owned, 'source', 'Internal access standard')
    expect(sourced.control).toStrictEqual({ owner: 'Ada', source: 'Internal access standard' })
    const unowned = withControlField(sourced, 'owner', '  ')
    expect(unowned.control).toStrictEqual({ source: 'Internal access standard' })
    expect(withControlField(unowned, 'source', '')).toStrictEqual(bare)

    // A date half written stays while another field is written, until it is written whole or cleared.
    const half = withControlField(withControlField(bare, 'reviewBy', '2027-02-3'), 'owner', 'Ada')
    expect(half.control).toStrictEqual({ reviewBy: '2027-02-3', owner: 'Ada' })

    // Whatever else the control holds is kept, and a control that holds only that stays.
    const noted = withControlField({ ...bare, control: { internalId: 'c-1' } as unknown as CheckControl }, 'evidence', 'The access list')
    expect(noted.control).toStrictEqual({ internalId: 'c-1', evidence: 'The access list' })
    expect(withControlField(noted, 'evidence', '')).toStrictEqual({ ...bare, control: { internalId: 'c-1' } })
  })

  it('says a date that is not one, and text too long, at their fields', () => {
    const draft = draftOf('team')
    const first = draft.rules[0]!
    first.rule = withControlField(withControlField(first.rule, 'reviewBy', '2027-02-30'), 'owner', 'x'.repeat(501))

    const { policy, problems } = readDraft(draft, [])
    expect(policy).toBeUndefined()
    expect(problems).toMatchObject({
      'rules[0].control.reviewBy': 'must be a calendar date written YYYY-MM-DD',
      'rules[0].control.owner': 'must be at most 500 characters',
    })
  })
})
