import { beforeEach, describe, expect, it } from 'vitest'
import type { Policy } from '../rules/policyFormat.ts'
import { model, node } from '../testing/fixtures.ts'
import { createInitialState, useDiagram } from './store.ts'

const policy: Policy = {
  schemaVersion: 1, id: 'acme', name: 'Acme rules', version: '1.0.0', maintainer: 'Platform', description: '',
  rules: [{ id: 'owner', severity: 'warn', appliesTo: ['database'], question: 'Who runs this store?', why: 'Someone has to be called.' }],
}
const asked = () => useDiagram.getState().findings.some((finding) => finding.packId === 'policy/acme')

describe('the policies of the open diagram', () => {
  beforeEach(async () => {
    useDiagram.setState(createInitialState(), true)
    await useDiagram.getState().open(model([node('db', 'database')]))
  })

  it('asks the questions of an added policy at once, and takes them back with one undo', () => {
    expect(useDiagram.getState().applyPolicy(policy)).toBeNull()
    expect(asked()).toBe(true)
    useDiagram.getState().undo()
    expect(asked()).toBe(false)
    expect(useDiagram.getState().model).not.toHaveProperty('policies')
  })

  it('stops asking when the policy is removed', () => {
    useDiagram.getState().applyPolicy(policy)
    useDiagram.getState().removePolicy('acme')
    expect(asked()).toBe(false)
  })

  it('returns why a policy cannot be added', () => {
    const before = useDiagram.getState().model
    expect(useDiagram.getState().applyPolicy({ ...policy, id: 'a:b' })).toContain('"a:b"')
    expect(useDiagram.getState().model).toBe(before)
  })
})
