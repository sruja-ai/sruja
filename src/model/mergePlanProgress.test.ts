import { describe, expect, it } from 'vitest'
import type { PlanSnapshot } from '../io/targetHistory.ts'
import type { ImplementationItem } from './implementationProgress.ts'
import { mergePlanProgress } from './mergePlanProgress.ts'

function row(key: string, status: string, item = key): ImplementationItem {
  return { key, status, item }
}

function snapshot(...items: ImplementationItem[]): PlanSnapshot {
  return { current: 'sha256:' + 'a'.repeat(64), target: 'sha256:' + 'b'.repeat(64), at: 1, id: 'base', items }
}

describe('mergePlanProgress', () => {
  it('combines independent edits by key, keeping account labels and order', () => {
    const base = snapshot(row('queue', ''), row('worker', 'Planned'))
    const local = [row('worker', ''), row('queue', '')]
    const remote = { ...snapshot(row('worker', 'Planned', 'Job'), row('queue', 'Built', 'Job')), id: 'new', at: 2 }
    const before = structuredClone({ base, local, remote })
    expect(mergePlanProgress(base, local, remote)).toEqual({
      kind: 'progress', items: [row('worker', '', 'Job'), row('queue', 'Built', 'Job')], conflicts: [],
    })
    expect({ base, local, remote }).toEqual(before)
  })

  it('accepts matching edits including clearing a status and leaves untouched rows alone', () => {
    const base = snapshot(row('one', 'Built'), row('two', ''), row('three', 'Planned'))
    const remote = snapshot(row('one', ''), row('two', 'In progress'), row('three', 'Planned'))
    expect(mergePlanProgress(base, remote.items, remote)).toEqual({ kind: 'progress', items: remote.items, conflicts: [] })
  })

  it('keeps local choices pending resolution and includes every competing status in account order', () => {
    const base = snapshot(row('a', 'Planned'), row('b', 'Built'), row('c', ''))
    const local = [row('a', ''), row('b', 'Deprecated'), row('c', '')]
    const remote = snapshot(row('b', '', 'Job'), row('a', 'Built', 'Job'), row('c', 'Planned'))
    expect(mergePlanProgress(base, local, remote)).toEqual({
      kind: 'progress', items: [row('b', 'Deprecated', 'Job'), row('a', '', 'Job'), row('c', 'Planned')],
      conflicts: [
        { key: 'b', item: 'Job', base: 'Built', local: 'Deprecated', remote: '' },
        { key: 'a', item: 'Job', base: 'Planned', local: '', remote: 'Built' },
      ],
    })
  })

  it.each(['current', 'target'])('requires review when the %s diagram changed even with identical keys', side => {
    const base = snapshot(row('a', 'Planned'))
    expect(mergePlanProgress(base, base.items, { ...base, [side]: 'sha256:' + 'c'.repeat(64) })).toEqual({ kind: 'revision' })
  })

  it('refuses missing, additional, substituted or ambiguous keys on any side', () => {
    const good = snapshot(row('a', ''), row('b', 'Built'))
    for (const bad of [snapshot(row('a', '')), snapshot(...good.items, row('c', '')),
      snapshot(row('b', ''), row('c', '')), snapshot(row('b', ''), row('b', 'Built'))]) {
      expect(mergePlanProgress(bad, good.items, good)).toEqual({ kind: 'revision' })
      expect(mergePlanProgress(good, bad.items, good)).toEqual({ kind: 'revision' })
      expect(mergePlanProgress(good, good.items, bad)).toEqual({ kind: 'revision' })
    }
  })

  it('accepts a comparison with no changes', () => {
    expect(mergePlanProgress(snapshot(), [], snapshot())).toEqual({ kind: 'progress', items: [], conflicts: [] })
  })
})
