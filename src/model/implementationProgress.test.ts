import { describe, expect, it } from 'vitest'
import { implementationStatuses, implementationProgress } from './implementationProgress.ts'
import type { ImplementationItem } from './implementationProgress.ts'

function row(key: string, item: string, status: string): ImplementationItem {
  return { key, item, status }
}

describe('implementationProgress', () => {
  it('offers the six statuses the transition plan can record', () => {
    expect(implementationStatuses).toEqual(['Built', 'In progress', 'Planned', 'Under consideration', 'Needs improvement', 'Deprecated'])
  })

  it('counts Built, In progress, Unspecified and total rows in the latest snapshot only', () => {
    const before = [row('a', 'Add Auth', 'Built'), row('b', 'Add Gateway', 'Built'), row('c', 'Add Cache', 'Planned'), row('d', 'Add Queue', '')]
    const after = [row('a', 'Add Auth', 'In progress'), row('b', 'Add Gateway', ''), row('c', 'Add Cache', 'Planned'), row('d', 'Add Queue', '')]
    expect(implementationProgress(before, after)).toEqual({
      built: 0,
      inProgress: 1,
      unspecified: 2,
      total: 4,
      changes: [
        { item: 'Add Auth', before: 'Built', after: 'In progress' },
        { item: 'Add Gateway', before: 'Built', after: 'Unspecified' },
      ],
    })
  })

  it('reports no change when both snapshots carry the same rows and statuses', () => {
    const rows = [row('a', 'Add Auth', 'Built'), row('b', 'Add Gateway', 'In progress'), row('c', 'Add Cache', ''), row('d', 'Add Queue', 'Deprecated')]
    expect(implementationProgress(rows, rows)).toEqual({ built: 1, inProgress: 1, unspecified: 1, total: 4, changes: [] })
  })

  it('matches rows by stable key even when the label changed between snapshots', () => {
    const before = [row('n1', 'Add Auth service', 'Planned')]
    const after = [row('n1', 'Change Auth service', 'Built')]
    expect(implementationProgress(before, after)).toEqual({
      built: 1,
      inProgress: 0,
      unspecified: 0,
      total: 1,
      changes: [{ item: 'Change Auth service', before: 'Planned', after: 'Built' }],
    })
  })

  it('reports no change when only the label moved and the status stayed the same', () => {
    const before = [row('n1', 'Add Auth service', 'In progress')]
    const after = [row('n1', 'Change Auth service', 'In progress')]
    expect(implementationProgress(before, after)).toEqual({ built: 0, inProgress: 1, unspecified: 0, total: 1, changes: [] })
  })

  it('reports a move from Unspecified to Built for a row that was left blank before', () => {
    const before = [row('n1', 'Add Auth service', '')]
    const after = [row('n1', 'Add Auth service', 'Built')]
    expect(implementationProgress(before, after)).toEqual({
      built: 1,
      inProgress: 0,
      unspecified: 0,
      total: 1,
      changes: [{ item: 'Add Auth service', before: 'Unspecified', after: 'Built' }],
    })
  })

  it('reads an added row as Not listed before, never as Built', () => {
    const before = [row('n0', 'Add Gateway', 'Built')]
    const after = [row('n0', 'Add Gateway', 'Built'), row('n1', 'Add Auth service', 'Built'), row('n2', 'Add Cache', '')]
    expect(implementationProgress(before, after)).toEqual({
      built: 2,
      inProgress: 0,
      unspecified: 1,
      total: 3,
      changes: [
        { item: 'Add Auth service', before: 'Not listed', after: 'Built' },
        { item: 'Add Cache', before: 'Not listed', after: 'Unspecified' },
      ],
    })
  })

  it('reads a removed row as Not listed after and keeps its recorded status before', () => {
    const before = [row('n1', 'Add Auth service', 'Built'), row('n2', 'Add Cache', '')]
    const after: ImplementationItem[] = []
    expect(implementationProgress(before, after)).toEqual({
      built: 0,
      inProgress: 0,
      unspecified: 0,
      total: 0,
      changes: [
        { item: 'Add Auth service', before: 'Built', after: 'Not listed' },
        { item: 'Add Cache', before: 'Unspecified', after: 'Not listed' },
      ],
    })
  })

  it('reads a whitespace-only status as Unspecified', () => {
    expect(implementationProgress([], [row('n1', 'Add Cache', '   ')])).toEqual({
      built: 0,
      inProgress: 0,
      unspecified: 1,
      total: 1,
      changes: [{ item: 'Add Cache', before: 'Not listed', after: 'Unspecified' }],
    })
  })

  it('lists changes in label order regardless of snapshot order', () => {
    const before = [row('z', 'Add Queue', 'Planned'), row('a', 'Add Auth', 'Built')]
    const after = [row('m', 'Add Cache', 'Built'), row('z', 'Add Queue', ''), row('a', 'Add Auth', 'Built')]
    expect(implementationProgress(before, after).changes.map(change => change.item)).toEqual(['Add Cache', 'Add Queue'])
    expect(implementationProgress(before, [...after].reverse())).toEqual(implementationProgress(before, after))
  })

  it('returns zero counts and no changes when both snapshots are empty', () => {
    expect(implementationProgress([], [])).toEqual({ built: 0, inProgress: 0, unspecified: 0, total: 0, changes: [] })
  })
})
