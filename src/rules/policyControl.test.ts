import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { appliedPolicyPacks } from '../model/appliedPolicies.ts'
import { model, node } from '../testing/fixtures.ts'
import { mergeFindings, presentationKey, questionKey, runRules } from './engine.ts'
import { controlProblems, readableControl } from './policyControl.ts'
import { parsePolicy } from './policyFormat.ts'
import type { Finding } from './types.ts'

/** A control with every field written, as a policy file holds it. */
const complete = {
  source: 'Internal access standard, section 4',
  sourceVersion: '4.2',
  scope: 'Every store that holds personal data',
  owner: 'Security team',
  evidence: 'The access list, and the date it was last read',
  reviewBy: '2027-02-28',
}

const check = { id: 'who-reads', severity: 'warn', appliesTo: ['database'], question: 'Who can read this store?', why: 'Access nobody named is access nobody checks.' }
const policyOf = (...rules: unknown[]) => ({ schemaVersion: 1, id: 'access', name: 'Access review', version: '1.0.0', maintainer: 'Security team', description: 'Who can reach what.', rules })

/** The findings of an applied policy, through the pack the review runs it as. */
const askedBy = (policy: unknown, drawing = model([node('db', 'database'), node('store', 'database')])) => {
  const read = parsePolicy(policy)
  if (!read.ok) throw new Error(read.errors.join(' '))
  return runRules(drawing, [core, ...appliedPolicyPacks([read.policy])]).filter((finding) => finding.packId === 'policy/access')
}

describe('the control of a check, read', () => {
  it('returns undefined where there is none, and where nothing of it can be read', () => {
    const nothing = [undefined, null, 'Security team', 42, [], {}, { source: '', owner: '   ', reviewBy: '2027-02-30', evidence: 'x'.repeat(501) }]
    for (const control of nothing) expect(readableControl(control)).toBeUndefined()
  })

  it('returns each of the six fields as written, and nothing else', () => {
    expect(readableControl({ ...complete, internalId: 'c-1' })).toStrictEqual(complete)
    expect(readableControl({ owner: ' Ada ' })).toStrictEqual({ owner: ' Ada ' })
  })

  it.each(['source', 'sourceVersion', 'scope', 'owner', 'evidence'] as const)('reads the field %s as text up to 500 characters, and not beyond, blank or another kind', (field) => {
    expect(readableControl({ [field]: 'x'.repeat(500) })).toStrictEqual({ [field]: 'x'.repeat(500) })
    expect(readableControl({ [field]: 'x'.repeat(501) })).toBeUndefined()
    expect(readableControl({ [field]: ' \t' })).toBeUndefined()
    expect(readableControl({ [field]: 500 })).toBeUndefined()
  })

  it('keeps what can be read of one written wrong, and leaves the rest out', () => {
    const wrong = { ...complete, owner: 42, reviewBy: '2027-02-30', evidence: null, scope: ['everywhere'], sourceVersion: 2027 }

    expect(readableControl(wrong)).toStrictEqual({ source: complete.source })
  })

  it.each(['2027-02-28', '2028-02-29', '2026-12-31', '1999-01-01'])('reads %s as the calendar date it is', (reviewBy) => {
    expect(readableControl({ reviewBy })).toStrictEqual({ reviewBy })
  })

  it.each(['2027-02-29', '2027-02-30', '2027-13-01', '2027-00-10', '2027-02-00', '2027-2-3', '2027-02-3', '27-02-03', '2027-02-28T00:00:00Z', ' 2027-02-28', 20270228])(
    'leaves %s out: it is not a calendar date written YYYY-MM-DD',
    (reviewBy) => {
      expect(readableControl({ reviewBy })).toBeUndefined()
    },
  )
})

describe('the control of a check, checked where a policy is imported', () => {
  it('has nothing to say of a policy without a control, or with one that reads', () => {
    for (const written of [policyOf(check), policyOf({ ...check, control: complete }), policyOf({ ...check, control: { internalId: 'c-1' } }), policyOf({ ...check, control: {} })]) {
      expect(controlProblems(written)).toEqual([])
    }
  })

  it('says one line for each problem, where in the file each is', () => {
    const written = policyOf(
      { ...check, control: { source: 'Internal access standard', owner: 42, evidence: 'x'.repeat(501), reviewBy: '2027-02-30' } },
      { ...check, id: 'who-writes', control: 'Security team' },
      check,
    )

    expect(controlProblems(written)).toEqual([
      'rules[0].control.owner: must be text',
      'rules[0].control.evidence: must be at most 500 characters',
      'rules[0].control.reviewBy: must be a calendar date written YYYY-MM-DD',
      'rules[1].control: must be an object',
    ])
  })

  it.each(['source', 'sourceVersion', 'scope', 'owner', 'evidence'] as const)('refuses the field %s written as anything but text, or longer than 500 characters, and takes 500', (field) => {
    for (const value of [42, null, true, [], {}]) {
      expect(controlProblems(policyOf({ ...check, control: { [field]: value } }))).toEqual([`rules[0].control.${field}: must be text`])
    }
    expect(controlProblems(policyOf({ ...check, control: { [field]: 'x'.repeat(501) } }))).toEqual([`rules[0].control.${field}: must be at most 500 characters`])
    expect(controlProblems(policyOf({ ...check, control: { [field]: 'x'.repeat(500) } }))).toEqual([])
  })

  it('takes text of any length up to 500 in the other fields and a wrong date beside them as separate problems', () => {
    const written = policyOf({ ...check, control: { source: 'x'.repeat(500), reviewBy: 'not a date', evidence: 'y'.repeat(600), internalId: 'c-1' } })

    expect(controlProblems(written)).toEqual(['rules[0].control.evidence: must be at most 500 characters', 'rules[0].control.reviewBy: must be a calendar date written YYYY-MM-DD'])
  })

  it.each([20270230, null, ['2027-02-28'], 'not a date', '2027-02-30', '2027-02-28T00:00:00Z'])('refuses reviewBy written as %j, whatever kind it is, in the same words', (reviewBy) => {
    expect(controlProblems(policyOf({ ...check, control: { reviewBy } }))).toEqual(['rules[0].control.reviewBy: must be a calendar date written YYYY-MM-DD'])
  })

  it('says nothing of data that is not a policy', () => {
    for (const written of [undefined, null, 42, 'policy', {}, { rules: 'none' }, { rules: [null, 42, 'check'] }]) expect(controlProblems(written)).toEqual([])
  })

  it('does not stop a diagram from keeping a policy whose control is written wrong', () => {
    const read = parsePolicy(policyOf({ ...check, control: { owner: 42, reviewBy: '2027-02-30' } }))

    expect(read).toEqual({ ok: true, policy: { schemaVersion: 1, id: 'access', name: 'Access review', version: '1.0.0', maintainer: 'Security team', description: 'Who can reach what.', rules: [{ ...check, control: { owner: 42, reviewBy: '2027-02-30' } }] } })
  })
})

describe('the control of a check, carried to its question', () => {
  it('reaches each finding of an applied policy, and the question they are read as', () => {
    const findings = askedBy(policyOf({ ...check, control: complete }))

    expect(findings).toHaveLength(2)
    for (const finding of findings) expect(finding.control).toStrictEqual(complete)
    const questions = mergeFindings(findings)
    expect(questions).toHaveLength(1)
    expect(questions[0]?.control).toStrictEqual(complete)
  })

  it('is left out whole where the policy has none, and nothing else of the finding changes', () => {
    const finding = askedBy(policyOf(check))[0]!

    expect('control' in finding).toBe(false)
    expect(Object.keys(finding)).toEqual(['ruleId', 'packId', 'severity', 'targetId', 'question', 'why'])
    expect(Object.keys(mergeFindings([finding])[0]!)).toEqual(['ruleId', 'packId', 'severity', 'question', 'why', 'findings'])
  })

  it('shows only what can be read of one written wrong in a saved policy, and goes on asking', () => {
    const findings = askedBy(policyOf({ ...check, control: { owner: 42, source: 'Internal access standard', reviewBy: '2027-02-30' } }))

    expect(findings.map((finding) => finding.question)).toEqual([check.question, check.question])
    expect(findings[0]?.control).toStrictEqual({ source: 'Internal access standard' })
  })

  it('keeps two checks of one policy apart, each with the control of its own', () => {
    const findings = askedBy(policyOf({ ...check, control: complete }, { ...check, id: 'who-restores', control: { owner: 'Platform team' } }), model([node('db', 'database')]))
    const questions = mergeFindings(findings)

    expect(questions.map((question) => [question.ruleId, question.control])).toEqual([['access/who-reads', complete], ['access/who-restores', { owner: 'Platform team' }]])
    expect(new Set(questions.map(presentationKey)).size).toBe(2)
  })

  it('never reads two findings as one question when they carry different controls, nor two cards as one', () => {
    const base: Finding = { ruleId: 'one', packId: 'policy/one', severity: 'warn', targetId: 'a', question: 'Who can read this?', why: 'Access nobody named is access nobody checks.' }
    const questions = mergeFindings([{ ...base, control: { owner: 'Ada' } }, { ...base, targetId: 'b', control: { owner: 'Grace' } }, { ...base, targetId: 'c', control: { owner: 'Ada' } }])

    expect(questions.map((question) => [question.control, question.findings.map((finding) => finding.targetId)])).toEqual([
      [{ owner: 'Ada' }, ['a', 'c']],
      [{ owner: 'Grace' }, ['b']],
    ])
    expect(new Set(questions.map(presentationKey)).size).toBe(2)
  })

  it('changes no key a question is saved under', () => {
    const plain = mergeFindings(askedBy(policyOf(check)))[0]!
    const controlled = mergeFindings(askedBy(policyOf({ ...check, control: complete })))[0]!

    expect(questionKey(controlled)).toBe(questionKey(plain))
  })
})
