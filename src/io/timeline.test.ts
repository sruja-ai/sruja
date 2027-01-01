import { describe, expect, it } from 'vitest'
import { structuralSnapshot } from './reviewDelta.ts'
import type { Model } from '../model/types.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import {
  buildLocalRevisions,
  buildTeamRevisions,
  collectTimelineDecisions,
  diffTimelineRevisions,
  extractDiagramModel,
  formatTimelineDate,
  isConfirmedEmptyHistory,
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
    expect(result.baselineSnapshotUnavailable).toBe(false)
    expect(result.revisions).toHaveLength(1)
  })

  it('exposes baselineSnapshotUnavailable when a recorded baseline snapshot is empty or unreadable', () => {
    const emptySnapshot: Model = {
      ...model([node('svc1', 'service')], []),
      checked: { by: 'Asha', at: '2026-12-01' },
      reviewBaseline: { at: '2026-12-01', by: 'Asha', snapshot: '' },
    }
    const badResult = buildLocalRevisions(emptySnapshot)
    expect(badResult.legacyCheckedWithoutBaseline).toBe(false)
    expect(badResult.baselineSnapshotUnavailable).toBe(true)
    expect(badResult.revisions).toHaveLength(1)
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

  it('detects reversed and retargeted connections with the same ID and preserves their linked decisions', () => {
    const before = model(
      [
        { ...node('a', 'service'), name: 'Service A' },
        { ...node('b', 'service'), name: 'Service B' },
        { ...node('c', 'service'), name: 'Service C' },
      ],
      [edge('a', 'b', {}, 'e1')],
    )
    const reversed: Model = {
      ...model(before.nodes, [edge('b', 'a', {}, 'e1')]),
      decisions: [{ id: 'd-rev', target: 'e1', statement: 'Reverse call direction.', status: 'accepted' }],
    }
    const retargeted: Model = {
      ...model(before.nodes, [edge('a', 'c', {}, 'e1')]),
      decisions: [{ id: 'd-ret', target: 'e1', statement: 'Route through Service C.', status: 'accepted' }],
    }

    const revResult = diffTimelineRevisions(before, reversed, reversed)
    expect(revResult.counts).toEqual({ added: 0, removed: 0, renamed: 0, changed: 1 })
    expect(revResult.summaryText).toBe('1 changed')
    expect(revResult.items).toEqual([
      { id: 'e1', targetType: 'connection', kind: 'changed', name: 'Service B → Service A', detail: 'Service A → Service B → Service B → Service A' },
    ])
    expect(revResult.decisions.map((d) => d.id)).toEqual(['d-rev'])

    const retResult = diffTimelineRevisions(before, retargeted, retargeted)
    expect(retResult.counts).toEqual({ added: 0, removed: 0, renamed: 0, changed: 1 })
    expect(retResult.summaryText).toBe('1 changed')
    expect(retResult.items).toEqual([
      { id: 'e1', targetType: 'connection', kind: 'changed', name: 'Service A → Service C', detail: 'Service A → Service B → Service A → Service C' },
    ])
    expect(retResult.decisions.map((d) => d.id)).toEqual(['d-ret'])
  })

  it('detects block type changes and preserves settings edits alongside renames', () => {
    const beforeType = model([{ ...node('q1', 'queue', { consumers: 1 }), name: 'Events' }], [])
    const afterType = model([{ ...node('q1', 'eventLog', { consumers: 1 }), name: 'Events' }], [])
    const typeResult = diffTimelineRevisions(beforeType, afterType, afterType)
    expect(typeResult.counts).toEqual({ added: 0, removed: 0, renamed: 0, changed: 1 })
    expect(typeResult.summaryText).toBe('1 changed')
    expect(typeResult.items).toEqual([
      { id: 'q1', targetType: 'block', kind: 'changed', name: 'Events', detail: 'queue → eventLog' },
    ])

    const beforeRename = model([{ ...node('svc1', 'service', { instances: 1 }), name: 'Orders' }], [])
    const afterRename = model([{ ...node('svc1', 'service', { instances: 2 }), name: 'Orders API' }], [])
    const renameResult = diffTimelineRevisions(beforeRename, afterRename, afterRename)
    expect(renameResult.counts).toEqual({ added: 0, removed: 0, renamed: 1, changed: 1 })
    expect(renameResult.summaryText).toBe('1 renamed, 1 changed')
    expect(renameResult.items).toEqual([
      { id: 'svc1', targetType: 'block', kind: 'renamed', name: 'Orders → Orders API' },
      { id: 'svc1', targetType: 'block', kind: 'changed', name: 'Orders API', detail: 'settings changed' },
    ])
  })

  it('summarizes layout changes for shared nodes without changing structural results', () => {
    const positioned = (id: string, name = 'Service') => ({ ...node(id, 'service'), name })
    const before = {
      ...model([positioned('svc1'), positioned('old1', 'Old')], []),
      layout: {
        svc1: { x: 10, y: 20, w: 100, h: 60 },
        old1: { x: 5, y: 6, w: 70, h: 40 },
      },
    }
    const moved = {
      ...before,
      layout: {
        svc1: { x: 30, y: 20, w: 100, h: 60 },
        old1: { x: 5, y: 6, w: 70, h: 40 },
      },
    }

    const layoutOnly = diffTimelineRevisions(before, moved, moved)
    expect(layoutOnly.summaryText).toBe('Layout changed')
    expect(layoutOnly.counts).toEqual({ added: 0, removed: 0, renamed: 0, changed: 0 })
    expect(layoutOnly.items).toEqual([])

    const resized = {
      ...before,
      layout: {
        svc1: { x: 10, y: 20, w: 120, h: 60 },
        old1: { x: 5, y: 6, w: 70, h: 40 },
      },
    }
    expect(diffTimelineRevisions(before, resized, resized).summaryText).toBe('Layout changed')

    const renamedAndMoved = {
      ...model([positioned('svc1', 'Service API'), positioned('old1', 'Old')], []),
      layout: {
        svc1: { x: 30, y: 20, w: 100, h: 60 },
        old1: { x: 5, y: 6, w: 70, h: 40 },
      },
    }
    const mixed = diffTimelineRevisions(before, renamedAndMoved, renamedAndMoved)
    expect(mixed.summaryText).toBe('1 renamed, Layout changed')
    expect(mixed.counts).toEqual({ added: 0, removed: 0, renamed: 1, changed: 0 })
    expect(mixed.items).toEqual([{ id: 'svc1', targetType: 'block', kind: 'renamed', name: 'Service → Service API' }])

    const sameValuesDifferentOrder = {
      ...before,
      layout: {
        svc1: { h: 60, w: 100, y: 20, x: 10 },
        old1: { h: 40, w: 70, y: 6, x: 5 },
      },
    }
    expect(diffTimelineRevisions(before, sameValuesDifferentOrder, sameValuesDifferentOrder).summaryText)
      .toBe('No structural changes between these revisions.')

    const addedAndRemoved = {
      ...model([positioned('svc1'), positioned('new1', 'New')], []),
      layout: {
        svc1: { x: 10, y: 20, w: 100, h: 60 },
        new1: { x: 50, y: 60, w: 90, h: 50 },
      },
    }
    const membership = diffTimelineRevisions(before, addedAndRemoved, addedAndRemoved)
    expect(membership.summaryText).toBe('1 added, 1 removed')
    expect(membership.counts).toEqual({ added: 1, removed: 1, renamed: 0, changed: 0 })

    const edgeMoved = {
      ...before,
      edgeLayout: { e1: { waypoints: [{ x: 40, y: 80 }] } },
    }
    expect(diffTimelineRevisions(before, edgeMoved, edgeMoved).summaryText).toBe('Layout changed')
  })

  it('flags review-record changes on full revisions without leaking private text', () => {
    const plain = model([node('svc1', 'service')], [])
    expect(diffTimelineRevisions(plain, { ...plain, dismissed: ['r1:svc1'] }, plain).summaryText).toBe('Review records changed')
    expect(diffTimelineRevisions(plain, { ...plain, dismissalNotes: { 'r1:svc1': 'Accepted risk.' } }, plain).summaryText).toBe('Review records changed')
    expect(diffTimelineRevisions(plain, { ...plain, checked: { by: 'Ari', at: '2026-12-20' } }, plain).summaryText).toBe('Review records changed')
    expect(diffTimelineRevisions(plain, { ...plain, enabledRules: ['opt-1'] }, plain).summaryText).toBe('Review records changed')
    expect(diffTimelineRevisions(plain, { ...plain, policyRecords: { v: 1 } }, plain).summaryText).toBe('Review records changed')
    expect(diffTimelineRevisions(plain, { ...plain, decisionBindings: { v: 1 } }, plain).summaryText).toBe('Review records changed')
    expect(diffTimelineRevisions(plain, { ...plain, dismissed: ['r1:svc1'] }, plain).summaryText).not.toContain('Accepted risk.')
  })

  it('summarizes comments only for full revisions and ignores compact baseline omissions', () => {
    const plain = model([node('svc1', 'service')], [])
    const commented = {
      ...plain,
      comments: [{ id: 'c1', target: 'svc1', author: 'Ari', at: '2026-12-20', text: 'Private comment body.' }],
    }
    const commentsOnly = diffTimelineRevisions(plain, commented, commented)
    expect(commentsOnly.summaryText).toBe('Comments changed')
    expect(commentsOnly.counts).toEqual({ added: 0, removed: 0, renamed: 0, changed: 0 })
    expect(commentsOnly.items).toEqual([])
    expect(commentsOnly.summaryText).not.toContain('Private comment body.')

    const explicitlyEmpty = { ...plain, comments: [] }
    expect(diffTimelineRevisions(plain, explicitlyEmpty, explicitlyEmpty).summaryText)
      .toBe('No structural changes between these revisions.')

    const earlier = {
      ...model([{ ...node('svc1', 'service'), name: 'Service' }], []),
      layout: { svc1: { x: 12, y: 22, w: 110, h: 65 } },
    }
    const later = {
      ...model([{ ...node('svc1', 'service'), name: 'Service API' }], []),
      layout: { svc1: { x: 32, y: 42, w: 150, h: 75 } },
      comments: [{ id: 'c2', target: 'svc1', author: 'Ari', at: '2026-12-21', text: 'Another private body.' }],
    }
    const compactEarlier = buildLocalRevisions({
      ...earlier,
      reviewBaseline: { snapshot: structuralSnapshot(earlier), by: 'Ari', at: '2026-12-20' },
    }).revisions.find((revision) => revision.source === 'review-baseline')!.model!
    const forward = diffTimelineRevisions(compactEarlier, later, later, undefined, 'before')
    expect(forward.summaryText).toBe('1 renamed')
    expect(forward.counts).toEqual({ added: 0, removed: 0, renamed: 1, changed: 0 })
    expect(forward.items).toEqual([{ id: 'svc1', targetType: 'block', kind: 'renamed', name: 'Service → Service API' }])

    const reverse = diffTimelineRevisions(later, compactEarlier, later, undefined, 'after')
    expect(reverse.summaryText).toBe('1 renamed')
    expect(reverse.counts).toEqual({ added: 0, removed: 0, renamed: 1, changed: 0 })
    expect(reverse.items).toEqual([{ id: 'svc1', targetType: 'block', kind: 'renamed', name: 'Service API → Service' }])
  })

  it('rejects malformed dates cleanly and formats valid ISO dates for display', () => {
    expect(parseTimelineDate('0')).toBeNull()
    expect(parseTimelineDate('2026-02-30')).toBeNull()
    expect(formatTimelineDate('not-a-date')).toBe('Date unavailable')
    expect(formatTimelineDate(null)).toBe('Date unavailable')
    expect(formatTimelineDate('2026-12-20')).toBe(
      new Date(Date.parse('2026-12-20')).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' }),
    )
    expect(formatTimelineDate('2026-12-20T10:15:00Z')).toBe(
      new Date(Date.parse('2026-12-20T10:15:00Z')).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }),
    )
  })

  it('includes and deduplicates decisions from both before and after models, keeping removed block ADRs unselectable', () => {
    const before: Model = {
      ...model([{ ...node('old1', 'cache'), name: 'Legacy cache' }], []),
      decisions: [
        { id: 'd-old', target: 'old1', statement: 'Use Redis for hot reads.', status: 'accepted', link: 'https://example.com/adr/old' },
        { id: 'd-shared', target: 'diagram', statement: 'Old diagram note.', status: 'accepted' },
      ],
    }
    const after: Model = {
      ...model([{ ...node('svc1', 'service'), name: 'API' }], []),
      decisions: [
        { id: 'd-shared', target: 'diagram', statement: 'Updated diagram note.', status: 'accepted' },
      ],
    }

    const combined = collectTimelineDecisions(before, after, after)
    expect(combined.map((d) => [d.id, d.statement])).toEqual([
      ['d-shared', 'Updated diagram note.'],
      ['d-old', 'Use Redis for hot reads.'],
    ])

    const result = diffTimelineRevisions(before, after, after)
    expect(result.decisions.find((d) => d.id === 'd-old')).toMatchObject({
      target: 'old1',
      targetName: 'Legacy cache',
      href: 'https://example.com/adr/old',
      selectable: false,
    })
  })

  it('matches remapped copies via source ID, publisher originals, and rejects genuinely absent IDs', () => {
    const rootModel = model([node('svc1', 'service')], [])
    const childModel = model([node('db1', 'database')], [])
    const bundle = {
      ok: true as const,
      id: 'pub-root',
      name: 'Root',
      model: rootModel,
      others: [{ id: 'pub-child', name: 'Child', model: childModel }],
      leftOut: [],
      warnings: [],
    }
    expect(extractDiagramModel(bundle, 'pub-root')).toEqual({ model: rootModel, matchedId: true })
    expect(extractDiagramModel(bundle, 'pub-child')).toEqual({ model: childModel, matchedId: true })
    expect(extractDiagramModel(bundle, 'absent-id')).toEqual({ model: rootModel, matchedId: false })
  })

  it('reports confirmed empty only when no revisions exist and no source is pending, signed-out, errored, or unreadable', () => {
    expect(isConfirmedEmptyHistory(1, { teamStatus: 'idle', legacyCheckedWithoutBaseline: false, baselineSnapshotUnavailable: false })).toBe(true)
    expect(isConfirmedEmptyHistory(1, { teamStatus: 'loading', legacyCheckedWithoutBaseline: false, baselineSnapshotUnavailable: false })).toBe(false)
    expect(isConfirmedEmptyHistory(1, { teamStatus: 'signed-out', legacyCheckedWithoutBaseline: false, baselineSnapshotUnavailable: false })).toBe(false)
    expect(isConfirmedEmptyHistory(1, { teamStatus: 'error', legacyCheckedWithoutBaseline: false, baselineSnapshotUnavailable: false })).toBe(false)
    expect(isConfirmedEmptyHistory(1, { teamStatus: 'ready', legacyCheckedWithoutBaseline: true, baselineSnapshotUnavailable: false })).toBe(false)
    expect(isConfirmedEmptyHistory(1, { teamStatus: 'ready', legacyCheckedWithoutBaseline: false, baselineSnapshotUnavailable: true })).toBe(false)
    expect(isConfirmedEmptyHistory(2, { teamStatus: 'ready', legacyCheckedWithoutBaseline: false, baselineSnapshotUnavailable: false })).toBe(false)
  })
})

describe('governance-only revisions', () => {
  const initial: Model = {
    ...model([node('db', 'database')]),
    decisions: [{ id: 'd1', target: 'db', statement: 'Retain for 30 days', status: 'accepted' }],
    policies: [{
      schemaVersion: 1, name: 'Data', id: 'data', version: '1', maintainer: 'Security', description: 'Retention',
      rules: [{ id: 'days', question: 'How long?', why: 'Check limits', severity: 'warn', appliesTo: ['database'] }],
    }],
  }
  const next: Model = {
    ...initial,
    decisions: [
      { ...initial.decisions![0]!, status: 'superseded' },
      { id: 'd2', target: 'db', statement: 'Retain for 14 days', status: 'accepted', supersedes: 'd1' },
    ],
    policies: [],
  }

  it('reports policy removals and decision replacements without structural edits', () => {
    const delta = diffTimelineRevisions(initial, next, next)
    expect(delta.items).toEqual([])
    expect(delta.policyChanges).toEqual(['policy Data 1 removed'])
    expect(delta.decisionChanges).toMatchObject([
      { kind: 'Superseded', changed: ['status'], decision: { id: 'd1' } },
      { kind: 'Added', decision: { id: 'd2', supersedes: 'd1' } },
    ])
    expect(diffTimelineRevisions(next, initial, next).decisionChanges).toMatchObject([
      { kind: 'Edited', decision: { status: 'accepted' } }, { kind: 'Removed', decision: { id: 'd2' } },
    ])
    expect(diffTimelineRevisions(next, next, next).decisionChanges).toEqual([])
  })

  it('avoids fabricated decision events and compares retained policies in either direction', () => {
    const live = { ...next, reviewBaseline: { snapshot: structuralSnapshot(initial), by: 'Lin', at: '2026-12-01' } }
    const baseline = buildLocalRevisions(live).revisions.find(r => r.source === 'review-baseline')!.model!
    const forward = diffTimelineRevisions(baseline, live, live, undefined, 'before')
    const reverse = diffTimelineRevisions(live, baseline, live, undefined, 'after')
    expect(forward.decisionChanges).toBeNull()
    expect(reverse.decisionChanges).toBeNull()
    expect(forward.policyChanges).toEqual(['policy Data 1 removed'])
    expect(reverse.policyChanges).toEqual(['policy Data 1 applied'])
  })
})
