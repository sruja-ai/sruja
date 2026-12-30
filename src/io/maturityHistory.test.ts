import { describe, expect, it } from 'vitest'
import { validHistory } from './maturityHistory.ts'

const rows = ['Components', 'Connections', 'Scenarios'].map(name => ({ name, designed: true, records: ['Review'], summary: 'Inventory' }))
const entry = { id: 'snapshot', at: 1700000000000, revision: 'sha256:' + 'a'.repeat(64), rows }

describe('local assessment snapshots', () => {
  it('accepts empty history and a complete snapshot', () => {
    expect(validHistory([])).toBe(true)
    expect(validHistory([entry])).toBe(true)
  })
  it('rejects malformed history instead of overwriting it', () => {
    for (const value of [null, {}, [null], [{ ...entry, revision: '' }], [{ ...entry, at: Infinity }],
      [{ ...entry, rows: rows.slice(1) }], [{ ...entry, rows: [rows[0], rows[0], rows[2]] }]]) {
      expect(validHistory(value)).toBe(false)
    }
  })
  it('rejects gaps, invalid notes and reports on an area without a design', () => {
    for (const bad of [{ records: [' ', 'test'] }, { records: [false] }, { records: ['x'.repeat(1201)] },
      { designed: false }, { records: ['a', 'b', 'c', 'd'] }]) {
      expect(validHistory([{ ...entry, rows: [{ ...rows[0], ...bad }, ...rows.slice(1)] }])).toBe(false)
    }
  })
})
