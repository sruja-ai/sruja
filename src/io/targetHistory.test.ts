import { describe, expect, it } from 'vitest'
import { targetHistory, validPlans } from './targetHistory.ts'

const item = { key: 'q', item: 'Add queue', status: 'Planned' }
const snapshot = {
  id: 'entry', at: 1700000000000, current: 'sha256:' + '1'.repeat(64),
  target: 'sha256:' + '2'.repeat(64), items: [item],
}

describe('implementation history in this browser', () => {
  it('allows no differences and unspecified work as well as reported statuses', () => {
    expect(validPlans([])).toBe(true)
    expect(validPlans([snapshot, { ...snapshot, id: 'old', items: [] }])).toBe(true)
    expect(validPlans([{ ...snapshot, items: [{ ...item, status: '' }] }])).toBe(true)
  })

  it('rejects ambiguous keys, unknown statuses and incomplete revisions', () => {
    for (const bad of [null, {}, { ...snapshot, items: [item, item] },
      { ...snapshot, items: [{ ...item, status: 'Verified' }] }, { ...snapshot, current: '' },
      { ...snapshot, target: 'yesterday' }, { ...snapshot, at: Infinity }]) {
      expect(validPlans([bad])).toBe(false)
    }
  })

  it('rejects invalid pairs before attempting to write', async () => {
    for (const pair of [{ currentId: 'a', targetId: 'a' }, { currentId: '', targetId: 'b' }]) {
      await expect(targetHistory(pair, { entry: snapshot })).rejects.toThrow('Invalid plan')
    }
  })
})
