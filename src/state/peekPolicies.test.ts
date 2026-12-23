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
  // Counts are kept per diagram and save, so each of these is a diagram of its own.
  const questionsWith = (id: string, policies: Policy[]) => beneathOf([stored(id, 'Top', [], { model: { ...drawing, policies } })], id)!.questions
  const usual = questionsWith('plain', [])

  expect(questionsWith('asking', [policy])).toBe(usual + 1)
  expect(questionsWith('turning-off', [{ ...policy, turnsOff: [coreFindings(drawing).find((finding) => finding.kind !== 'invariant')!.ruleId] }])).toBe(usual)
})
