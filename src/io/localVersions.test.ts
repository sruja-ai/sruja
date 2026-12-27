import { describe, expect, it } from 'vitest'
import { model, node } from '../testing/fixtures.ts'
import type { LocalVersion } from './localVersions.ts'
import { saveVersion, withVersion } from './localVersions.ts'

function version(at: number, kind: LocalVersion['kind'] = 'automatic'): LocalVersion {
  return { id: String(at), at, kind, label: 'Test', model: model([node(String(at), 'service')]) }
}

describe('local version history', () => {
  it('keeps named versions and protects restore backups from automatic saves', () => {
    const first = version(1, 'named')
    let rows = [first]
    for (let i = 2; i < 50; i++) rows = withVersion(rows, version(i, 'backup'))
    for (let i = 1; i <= 25; i++) rows = withVersion(rows, version(i * 700000))
    expect(rows).toHaveLength(26)
    expect(rows.filter(row => row.kind === 'backup')).toHaveLength(5)
    expect(rows.at(-1)).toBe(first)
    expect(rows.find(row => row.kind === 'backup')?.at).toBe(49)
  })
  it('does not consume a second backup slot on retry', () => {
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
