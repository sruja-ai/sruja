import { expect, it } from 'vitest'
import { readStanding, standingText } from './versionStanding.ts'

const pending = { outcome: 'waiting', total: 3, approved: 1, changes: 0, lastApproved: 1 }

it('keeps reviewer access counts separate from votes and strips identifying fields', () => {
  const value = { ...pending, missingAccess: 2 }
  const standing = readStanding({ ...value, reviewers: ['secret@example.org'] }, 2)
  expect(standing).toEqual(value)
  expect(standingText(standing!, 2)).toContain('2 awaiting access · Last approved v1')
  expect(readStanding(pending, 2)).not.toHaveProperty('missingAccess')
  expect(readStanding({ ...pending, missingAccess: 0 }, 2)?.missingAccess).toBe(0)
})

it('rejects invalid counts and never counts a decision as missing access', () => {
  for (const missingAccess of [-1, 0.5, 3, null, '2']) {
    expect(readStanding({ ...pending, missingAccess }, 2)).toBeNull()
  }
  const changes = { ...pending, outcome: 'changes', changes: 1 }
  expect(readStanding({ ...changes, missingAccess: 2 }, 2)).toBeNull()
  expect(readStanding({ ...changes, missingAccess: 1 }, 2)?.outcome).toBe('changes')
})
