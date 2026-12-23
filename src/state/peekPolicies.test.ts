import { expect, it } from 'vitest'
import type { Policy } from '../rules/policyFormat.ts'
import { coreFindings, model, node, stored } from '../testing/fixtures.ts'
import { structuralSnapshot } from '../io/reviewDelta.ts'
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

it('shows a stored diagram on the map whose policies do not read', () => {
  const drawing = model([node('db', 'database')])
  const reviewed = { ...drawing, checked: { by: 'Asha', at: '2026-12-03' }, reviewBaseline: { by: 'Asha', at: '2026-12-03', snapshot: structuralSnapshot(drawing) } }
  const unread = { ...reviewed, policies: [{}] } as unknown as typeof drawing
  expect(beneathOf([stored('unread', 'Top', [], { model: unread })], 'unread')).toMatchObject({ blocks: 1 })
})
