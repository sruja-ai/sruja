import { describe, expect, it } from 'vitest'
import { structuralSnapshot } from './reviewDelta.ts'
import type { Model } from '../model/types.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import {
  buildLocalRevisions,
  buildTeamRevisions,
  diffTimelineRevisions,
  formatTimelineDate,
  mergeTimelineRevisions,
  parseTimelineDate,
} from './timeline.ts'

describe('architecture evolution timeline (#281)', () => {
  it('returns only the current copy when no baseline or team versions exist', () => {
    const plain = model([node('svc1', 'service')], [])
    const result = buildLocalRevisions(plain, '2026-12-23T10:00:00Z')

    expect(result.legacyCheckedWithoutBaseline).toBe(false)
    expect(result.revisions).toHaveLength(1)
    expect(result.revisions[0]).toMatchObject({
      id: 'current',
      source: 'current',
      scope: 'diagram',
      label: 'Current working copy',
      at: '2026-12-23T10:00:00Z',
    })
  })

  it('flags legacy checked diagrams that have no baseline snapshot', () => {
    const legacy: Model = {
      ...model([node('svc1', 'service')], []),
      checked: { by: 'Asha', at: '2026-12-01' },
    }
    const result = buildLocalRevisions(legacy)

    expect(result.legacyCheckedWithoutBaseline).toBe(true)
    expect(result.revisions).toHaveLength(1)
  })

  it('includes a review baseline and merges team versions newest-first without inventing events', () => {
    const base = model([node('svc1', 'service')], [])
    const current: Model = {
      ...base,
      nodes: [node('svc1', 'service'), node('db1', 'database')],
      edges: [edge('svc1', 'db1')],
      checked: { by: 'Asha', at: '2026-12-10T09:00:00Z' },
      reviewBaseline: { at: '2026-12-10T09:00:00Z', by: 'Asha', snapshot: structuralSnapshot(base) },
    }
    const local = buildLocalRevisions(current, '2026-12-23T10:00:00Z').revisions
    const team = buildTeamRevisions('share123', [
      { n: 1, publishedAt: '2026-12-05T12:00:00Z', publishedBy: 'Dev', note: 'Initial', summary: '+ API' },
      { n: 2, publishedAt: '2026-12-15T12:00:00Z', publishedBy: 'Asha', note: 'Add DB', summary: '+ DB' },
    ])

    const merged = mergeTimelineRevisions(local, team)
    expect(merged.map((one) => one.id)).toEqual(['current', 'team:2', 'review-baseline', 'team:1'])
    expect(merged[1]?.scope).toBe('team-link')
    expect(merged[2]?.scope).toBe('diagram')
  })

  it('computes readable diffs and links only matching or diagram-level decisions with safe hrefs', () => {
    const before = model(
      [{ ...node('svc1', 'service'), name: 'Orders' }, { ...node('old1', 'cache'), name: 'Old cache' }],
      [edge('svc1', 'old1')],
    )
    const after: Model = {
      ...model(
        [{ ...node('svc1', 'service'), name: 'Orders API' }, { ...node('db1', 'database'), name: 'Orders DB' }],
        [edge('svc1', 'db1', {}, 'e-db')],
      ),
      decisions: [
        {
          id: 'd1',
          target: 'db1',
          statement: 'Use Postgres for orders durability.',
          status: 'accepted',
          date: '2026-12-20',
          link: 'https://example.com/adr/001',
        },
        {
          id: 'd2',
          target: 'diagram',
          statement: 'Drop caching until read latency exceeds target.',
          status: 'accepted',
          link: 'javascript:alert(1)',
        },
        {
          id: 'd3',
          target: 'unrelated',
          statement: 'Not related to this diff.',
          status: 'accepted',
        },
      ],
    }

    const result = diffTimelineRevisions(before, after, after)
    expect(result.counts).toEqual({ added: 2, removed: 2, renamed: 1, changed: 0 })
    expect(result.summaryText).toBe('2 added, 2 removed, 1 renamed')
    expect(result.items.map((item) => [item.kind, item.targetType, item.name])).toEqual([
      ['added', 'block', 'Orders DB'],
      ['removed', 'block', 'Old cache'],
      ['renamed', 'block', 'Orders → Orders API'],
      ['added', 'connection', 'Orders API → Orders DB'],
      ['removed', 'connection', 'Orders → Old cache'],
    ])
    expect(result.decisions.map((decision) => [decision.id, decision.href, decision.selectable])).toEqual([
      ['d1', 'https://example.com/adr/001', true],
      ['d2', null, false],
    ])
  })

  it('rejects malformed dates cleanly and formats valid ISO dates for display', () => {
    expect(parseTimelineDate('0')).toBeNull()
    expect(parseTimelineDate('2026-02-30')).toBeNull()
    expect(formatTimelineDate('not-a-date')).toBe('Date unavailable')
    expect(formatTimelineDate(null)).toBe('Date unavailable')
    expect(formatTimelineDate('2026-12-20')).toContain('2026')
    expect(formatTimelineDate('2026-12-20T10:15:00Z')).toContain('Dec')
  })
})
