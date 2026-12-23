import { expect, it } from 'vitest'
import { publishRefusalReason } from './shareFlows.ts'

it('tells an owner who moved to another Workspace how to go on, and not someone making a first link', () => {
  expect(publishRefusalReason('team', true)).toContain('Stop it, then make a new one')
  expect(publishRefusalReason('team', false)).not.toContain('Stop it')
  expect(publishRefusalReason('word', true)).toContain('Sign in again')
})
