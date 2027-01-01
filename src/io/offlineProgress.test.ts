import { describe, expect, it } from 'vitest'
import { queuedProgress, readProgress, validOfflineProgress, writeProgress, type OfflineProgress } from './offlineProgress.ts'

function checkpoint(): OfflineProgress {
  const queue = { key: 'q', item: 'Queue', status: 'Planned' }
  const worker = { key: 'w', item: 'Worker', status: 'Built' }
  return {
    id: crypto.randomUUID(), token: crypto.randomUUID(), at: 3, version: crypto.randomUUID(),
    base: {
      id: 'baseline', at: 2, current: 'sha256:' + '1'.repeat(64), target: 'sha256:' + '2'.repeat(64),
      items: [queue, worker],
    },
    items: [{ ...worker, status: '' }, { ...queue, status: 'In progress' }],
  }
}

describe('offline account plan checkpoints', () => {
  it('preserves reordered statuses, explicit clearing and the identity of uncertain saves', () => {
    const row = checkpoint()
    expect(validOfflineProgress(row)).toBe(true)
    expect(validOfflineProgress({ ...row, attempted: crypto.randomUUID() })).toBe(true)
  })

  it('rejects incompatible item keys, unsupported statuses, extra fields and invalid revisions', () => {
    const row = checkpoint()
    const [a, b] = row.items
    for (const patch of [
      { id: 'other' }, { token: 'x' }, { version: null }, { attempted: 'x' }, { at: Infinity },
      { items: [a] }, { items: [a, a] }, { items: [a, { ...b, key: 'other' }] },
      { items: [a, { ...b, status: 'Verified' }] }, { items: [{ ...a, secret: 'token' }, b] },
      { base: { ...row.base, current: 'unspecified' } }, { base: { ...row.base, model: {} } },
      { base: { ...row.base, items: [a, { ...b, auth: 'secret' }] } }, { diagram: {} },
      { items: Object.assign([...row.items], { extra: 'secret' }) },
    ]) expect(validOfflineProgress({ ...row, ...patch })).toBe(false)
  })

  it('checks the account scope, plan identity and replacement token before opening a transaction', async () => {
    const row = checkpoint()
    await expect(queuedProgress('  ')).rejects.toThrow('Missing account scope')
    await expect(readProgress('account', '')).rejects.toThrow('Invalid plan ID')
    await expect(writeProgress('', row.id, undefined, row)).rejects.toThrow('Missing account scope')
    await expect(writeProgress('account', crypto.randomUUID(), undefined, row)).rejects.toThrow('Invalid offline progress')
    await expect(writeProgress('account', row.id, row.token, row)).rejects.toThrow('Invalid offline progress')
    await expect(writeProgress('account', row.id, 'old', null)).rejects.toThrow('Invalid offline progress')
  })
})
