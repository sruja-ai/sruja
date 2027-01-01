import { describe, expect, it } from 'vitest'
import type { AssessmentSnapshot } from '../io/maturityHistory.ts'
import type { MaturityRow } from '../model/maturityProgress.ts'
import { overviewMaturity } from './overviewMaturity.ts'

function row(name: string, designed: boolean, records: string[] = [], summary = ''): MaturityRow {
  return { name, designed, records, summary }
}

function revision(n: number): string {
  return 'sha256:' + String(n).padStart(64, '0')
}

function snapshot(id: string, revision: string, rows: MaturityRow[]): AssessmentSnapshot {
  return { id, at: Date.parse('2027-01-01T00:00:00Z'), revision, rows }
}

describe('overview maturity subtitle', () => {
  const current = revision(1)
  const unchanged = [
    row('Components', true, ['Reviewed by Ada'], '3 items'),
    row('Connections', true, ['Reviewed by Ada'], '2 links'),
    row('Scenarios', false, [], '0 scenarios'),
  ]
  const later = [
    row('Components', true, ['Reviewed by Ada', 'Validated by CI'], '3 items'),
    row('Connections', true, ['Reviewed by Ada'], '2 links'),
    row('Scenarios', false, [], '0 scenarios'),
  ]

  it('asks for the first assessment when nothing is saved', () => {
    expect(overviewMaturity([], current)).toBe('No saved assessment')
  })

  it('asks for a reassessment when the newest save belongs to another revision', () => {
    const history = [snapshot('b', revision(2), unchanged), snapshot('a', current, unchanged)]
    expect(overviewMaturity(history, current)).toBe('Reassess this revision')
  })

  it('counts the first save without comparing anything', () => {
    expect(overviewMaturity([snapshot('a', current, unchanged)], current)).toBe('1 saved assessment')
  })

  it('counts saves instead of areas when the last two matching saves read the same', () => {
    const history = [snapshot('b', current, unchanged), snapshot('a', current, unchanged)]
    expect(overviewMaturity(history, current)).toBe('2 saved assessments')
  })

  it('reports one changed area across the last two matching saves and skips unchanged dimensions', () => {
    const history = [snapshot('b', current, later), snapshot('a', current, unchanged)]
    expect(overviewMaturity(history, current)).toBe('1 area changed')
  })

  it('reports each changed area in the plural', () => {
    const rows = [
      row('Components', true, ['Reviewed by Ada', 'Validated by CI'], '3 items'),
      row('Connections', true, ['Reviewed by Asha'], '2 links'),
      row('Scenarios', false, [], '0 scenarios'),
    ]
    const history = [snapshot('b', current, rows), snapshot('a', current, unchanged)]
    expect(overviewMaturity(history, current)).toBe('2 areas changed')
  })

  it('compares only saves of this revision, leaving other revisions out of count and comparison', () => {
    const history = [
      snapshot('c', current, later),
      snapshot('b', revision(2), unchanged),
      snapshot('a', current, unchanged),
    ]
    expect(overviewMaturity(history, current)).toBe('1 area changed')
  })

  it('compares only the last two matching saves, not the whole history', () => {
    const history = [
      snapshot('c', current, unchanged),
      snapshot('b', current, unchanged),
      snapshot('a', current, later),
    ]
    expect(overviewMaturity(history, current)).toBe('3 saved assessments')
  })
})
