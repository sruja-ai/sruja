import { describe, expect, it } from 'vitest'
import { maturityProgress } from './maturityProgress.ts'
import type { MaturityRow } from './maturityProgress.ts'

function row(name: string, designed: boolean, records: string[] = [], summary = ''): MaturityRow {
  return { name, designed, records, summary }
}

describe('maturityProgress', () => {
  it('classifies advanced, lower, updated, unchanged, added and removed rows in one comparison', () => {
    const before = [
      row('Components', true, ['Reviewed by Ada'], '3 items'),
      row('Connections', true, ['Reviewed by Ada', 'Validated by CI'], '2 items'),
      row('Scenarios', false, [], '0 scenarios'),
      row('Deployments', true, ['Reviewed by Ada'], '1 item'),
      row('Data stores', true, ['Reviewed by Ada'], '2 items'),
    ]
    const after = [
      row('Components', true, ['Reviewed by Ada', 'Validated by CI'], '3 items'),
      row('Connections', true, ['Reviewed by Ada'], '2 items'),
      row('Scenarios', true, [], '1 scenario'),
      row('Data stores', true, ['Reviewed by Asha'], '2 items'),
      row('Environments', false, [], '0 items'),
    ]
    expect(maturityProgress(before, after)).toEqual([
      { name: 'Components', change: 'advanced' },
      { name: 'Connections', change: 'lower' },
      { name: 'Data stores', change: 'updated' },
      { name: 'Deployments', change: 'removed' },
      { name: 'Environments', change: 'added' },
      { name: 'Scenarios', change: 'advanced' },
    ])
  })

  it('matches rows by name, not by position', () => {
    const before = [row('Alpha', false), row('Beta', true, ['Reviewed by Ada'])]
    const after = [row('Beta', true, ['Reviewed by Ada']), row('Alpha', true)]
    expect(maturityProgress(before, after)).toEqual([
      { name: 'Alpha', change: 'advanced' },
      { name: 'Beta', change: 'unchanged' },
    ])
  })

  it('returns the same result when both snapshots list their rows in a different order', () => {
    const before = [row('Components', true, ['Reviewed by Ada'], '3 items'), row('Scenarios', false, [], '0 scenarios')]
    const after = [row('Scenarios', false, [], '0 scenarios'), row('Components', true, ['Reviewed by Ada'], '3 items')]
    expect(maturityProgress(before, after)).toEqual(maturityProgress(after, before))
  })

  it('lists rows in name order regardless of snapshot order', () => {
    const changes = maturityProgress([row('Zeta', false)], [row('Alpha', false), row('Zeta', false), row('Mid', true)])
    expect(changes.map(change => change.name)).toEqual(['Alpha', 'Mid', 'Zeta'])
  })

  it('moves a dimension one stage up from Concept when it becomes designed with no records', () => {
    expect(maturityProgress([row('Scenarios', false)], [row('Scenarios', true)])).toEqual([{ name: 'Scenarios', change: 'advanced' }])
  })

  it('moves a dimension back down to Concept when its design disappears', () => {
    expect(maturityProgress([row('Scenarios', true, [], '1 scenario')], [row('Scenarios', false, [], '0 scenarios')])).toEqual([{ name: 'Scenarios', change: 'lower' }])
  })

  it('advances one stage per added record up to three records', () => {
    expect(maturityProgress([row('Components', true, ['Reviewed by Ada'])], [row('Components', true, ['Reviewed by Ada', 'Validated by CI'])])).toEqual([{ name: 'Components', change: 'advanced' }])
  })

  it('stops raising the stage beyond three records but reports further records as updated', () => {
    const reviewed = ['Reviewed by Ada', 'Validated by CI', 'Verified in staging']
    expect(maturityProgress([row('Components', true, reviewed)], [row('Components', true, [...reviewed, 'Rechecked by Asha'])])).toEqual([{ name: 'Components', change: 'updated' }])
  })

  it('reports updated when a record is rewritten without changing the stage', () => {
    expect(maturityProgress([row('Components', true, ['Reviewed by Ada'])], [row('Components', true, ['Reviewed by Asha'])])).toEqual([{ name: 'Components', change: 'updated' }])
  })

  it('reports updated when only the summary text changes at the same stage', () => {
    expect(maturityProgress([row('Components', true, ['Reviewed by Ada'], '3 items')], [row('Components', true, ['Reviewed by Ada'], '4 items')])).toEqual([{ name: 'Components', change: 'updated' }])
  })

  it('reports unchanged when stage, records and summary all match', () => {
    expect(maturityProgress([row('Components', true, ['Reviewed by Ada'], '3 items')], [row('Components', true, ['Reviewed by Ada'], '3 items')])).toEqual([{ name: 'Components', change: 'unchanged' }])
  })

  it('does not count blank records as evidence or call them a change', () => {
    expect(maturityProgress([row('Components', true)], [row('Components', true, ['   '])])).toEqual([{ name: 'Components', change: 'unchanged' }])
    expect(maturityProgress([row('Components', true, ['Reviewed by Ada'])], [row('Components', true, ['Reviewed by Ada', '  '])])).toEqual([{ name: 'Components', change: 'unchanged' }])
  })

  it('reports updated when records differ on two Concept rows, since records are evidence text', () => {
    expect(maturityProgress([row('Scenarios', false)], [row('Scenarios', false, ['Reviewed by Ada'])])).toEqual([{ name: 'Scenarios', change: 'updated' }])
  })

  it('reports every row as added or removed when one side is empty', () => {
    expect(maturityProgress([], [row('Components', false)])).toEqual([{ name: 'Components', change: 'added' }])
    expect(maturityProgress([row('Components', false)], [])).toEqual([{ name: 'Components', change: 'removed' }])
    expect(maturityProgress([], [])).toEqual([])
  })
})
