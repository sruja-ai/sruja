import { expect, it } from 'vitest'
import type { Policy } from '../rules/policyFormat.ts'
import { coreFindings, model, node, stored } from '../testing/fixtures.ts'
import { beneathOf } from './peek.ts'

it('counts the questions of the policies applied to a diagram, and not the ones they turn off', () => {
  const drawing = model([node('db', 'database')])
  const policy: Policy = {
    schemaVersion: 1, id: 'acme', name: 'Acme rules', version: '1.0.0', maintainer: 'Platform team', description: '',
    rules: [{ id: 'owner', severity: 'warn', appliesTo: ['database'], question: 'Who runs this store?', why: 'Someone has to be called.' }],
  }
  const questionsWith = (policies: Policy[]) => beneathOf([stored('top', 'Top', [], { model: { ...drawing, policies } })], 'top')!.questions
  const usual = questionsWith([])

  expect(questionsWith([policy])).toBe(usual + 1)
  expect(questionsWith([{ ...policy, turnsOff: [coreFindings(drawing).find((finding) => finding.kind !== 'invariant')!.ruleId] }])).toBe(usual)
})
