import { describe, expect, it } from 'vitest'
import { draftOf, newCheck, newPart, readDraft } from './policyDraft.ts'
import { idProblem } from '../model/appliedPolicies.ts'
import type { Condition } from '../rules/conditions.ts'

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
