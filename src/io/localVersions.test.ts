import { describe, expect, it } from 'vitest'
import { model, node } from '../testing/fixtures.ts'
import type { LocalVersion } from './localVersions.ts'
import { saveVersion, trimmedBackups, withVersion } from './localVersions.ts'

function version(at: number, kind: LocalVersion['kind'] = 'automatic'): LocalVersion {
  return { id: String(at), at, kind, label: 'Test', model: model([node(String(at), 'service')]) }
}

describe('local version history', () => {
  it('gives up no backup until its restore has happened, then keeps the newest five and the named versions', () => {
    const first = version(1, 'named')
    let rows = [first]
    for (let i = 2; i < 50; i++) rows = withVersion(rows, version(i, 'backup'))
    // Writing a backup is not a restore: until the restore has happened, nothing older goes.
    expect(rows.filter(row => row.kind === 'backup')).toHaveLength(48)
    for (let i = 1; i <= 25; i++) rows = withVersion(rows, version(i * 700000))
    const kept = trimmedBackups(rows, '49')
    expect(kept).toHaveLength(26)
    expect(kept.filter(row => row.kind === 'backup')).toHaveLength(5)
    expect(kept.at(-1)).toBe(first)
    expect(kept.find(row => row.kind === 'backup')?.at).toBe(49)
  })
  it('keeps newer backups from other attempts and preserves the anchored backup plus four older ones', () => {
    const named = version(100, 'named')
    const rows = [named, ...[11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map(at => version(at, 'backup'))]
    const kept = trimmedBackups(rows, '6')
    expect(kept.map(row => row.id)).toEqual(['100', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2'])
    expect(trimmedBackups(rows, 'missing')).toBe(rows)
  })
  it('does not write a second backup of a drawing the newest backup already holds', () => {
    const rows = [version(1, 'backup')]
    expect(withVersion(rows, { ...version(1, 'backup'), at: 2 })).toBe(rows)
    expect(withVersion(rows, version(2, 'backup'))).toHaveLength(2)
  })
  it('skips repeat snapshots and groups edits for ten minutes', () => {
    const rows = [version(1)]
    expect(withVersion(rows, version(600000))).toBe(rows)
    expect(withVersion(rows, { ...version(1), at: 700000 })).toBe(rows)
    expect(withVersion(rows, version(600001))).toHaveLength(2)
    expect(withVersion(rows, version(2, 'named'))).toHaveLength(2)
    expect(withVersion(rows, version(2, 'backup'))).toHaveLength(2)
  })
  it('rejects missing diagram identity and empty or oversized labels', async () => {
    for (const label of [' ', 'x'.repeat(81)]) await expect(saveVersion('id', model([]), 'named', label)).rejects.toThrow('version name')
    await expect(saveVersion('', model([]), 'backup')).rejects.toThrow()
  })
})
