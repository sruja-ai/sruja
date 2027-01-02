import { describe, expect, it } from 'vitest'
import { reviewBriefingOf } from './reviewBriefing.ts'
import type { Model } from './types.ts'

const bare = (over: Partial<Model> = {}): Model => ({
  version: 1,
  nodes: [],
  edges: [],
  layout: {},
  dismissed: [],
  packs: [],
  ...over,
})

const node = (id: string, name: string) => ({ id, type: 'service', name, props: {} })

describe('the review briefing', () => {
  it('is all empty for a bare model', () => {
    expect(reviewBriefingOf(bare())).toEqual({
      purpose: undefined,
      journeys: [],
      freshness: [],
      requirements: [],
      decisions: [],
      putAside: [],
      unresolvedConcerns: [],
      comments: [],
      flows: [],
    })
  })

  it('keeps a superseded decision beneath the one that replaced it, never on its own', () => {
    const model = bare({
      nodes: [node('svc1', 'Orders API')],
      decisions: [
        { id: 'd1', target: 'svc1', statement: 'Use one database.', status: 'superseded' },
        { id: 'd2', target: 'svc1', statement: 'Use a read replica.', status: 'accepted', supersedes: 'd1', context: 'Load grew.' },
      ],
    })
    const briefing = reviewBriefingOf(model)
    expect(briefing.decisions).toHaveLength(1)
    expect(briefing.decisions[0]!.decision.id).toBe('d2')
    expect(briefing.decisions[0]!.targetName).toBe('Orders API')
    expect(briefing.decisions[0]!.supersedes?.decision.id).toBe('d1')
  })

  it('lists what was put aside with its reason, and names a block that is gone as nothing', () => {
    const model = bare({
      nodes: [node('db1', 'Orders DB')],
      dismissed: ['core-db-no-backup:db1', 'core-no-timeout:gone'],
      dismissalNotes: { 'core:core-db-no-backup:high:No backup:Add one': 'Accepted risk: the vendor keeps daily snapshots.' },
    })
    expect(reviewBriefingOf(model).putAside).toEqual([
      { key: 'core-db-no-backup:db1', target: 'db1', targetName: 'Orders DB', note: 'Accepted risk: the vendor keeps daily snapshots.' },
      { key: 'core-no-timeout:gone', target: 'gone', targetName: null },
    ])
  })

  it('keeps no reason where one rule carries two different ones, since the file does not say which block each belongs to', () => {
    const model = bare({
      nodes: [node('db1', 'Orders DB'), node('db2', 'Reports DB')],
      dismissed: ['core-db-no-backup:db1', 'core-db-no-backup:db2'],
      dismissalNotes: {
        'core:core-db-no-backup:high:No backup:Add one': 'Accepted risk: the vendor keeps daily snapshots.',
        'core:core-db-no-backup:high:No backup at night:Add a nightly one': 'Accepted risk: rebuilt from the warehouse nightly.',
      },
    })
    expect(reviewBriefingOf(model).putAside.map((one) => one.note)).toEqual([undefined, undefined])
  })

  it('reads only well-shaped requirements that name something here, once each', () => {
    const model = bare({
      nodes: [node('svc1', 'Orders API')],
      requirements: 'not a list' as unknown as Model['requirements'],
    })
    expect(reviewBriefingOf(model).requirements).toEqual([])

    const good = {
      id: 'r1',
      text: 'Audit every state change.',
      targets: ['svc1'],
      sourceUrl: 'https://docs.example.com/req',
      sourceLabel: 'Requirements v1.2',
      copiedAt: '2026-12-20',
    }
    const shaped = bare({
      nodes: [node('svc1', 'Orders API')],
      requirements: [
        good,
        { ...good, id: 'r1' },
        { id: 'r2', text: 'The drawing itself says this.', targets: ['diagram'] },
        { id: 'r3', text: 'Names only a block that is gone.', targets: ['gone'] },
        { text: 'no id' } as unknown as (typeof good),
      ],
    })
    expect(reviewBriefingOf(shaped).requirements.map((one) => one.id)).toEqual(['r1', 'r2'])
  })

  it('resolves journeys to the flows of this drawing and keeps a missing one named as missing', () => {
    const model = bare({
      overview: {
        purpose: 'Take orders and get paid.',
        journeys: [
          { diagram: 'orders', flow: 'buy' },
          { diagram: 'orders', flow: 'gone' },
        ],
      },
      flows: [{ id: 'buy', name: 'Buy an order', steps: [] }],
    })
    expect(reviewBriefingOf(model).journeys).toEqual([
      { label: 'Buy an order', flowId: 'buy', flowName: 'Buy an order' },
      { label: 'gone', flowId: 'gone', flowName: null },
    ])
  })

  it('says how fresh the drawing is when it was ever checked', () => {
    const model = bare({ checked: { by: 'Asha', at: '2026-12-03' } })
    expect(reviewBriefingOf(model).freshness.join(' ')).toContain('Reviewed by Asha on 2026-12-03')
    expect(reviewBriefingOf(bare()).freshness).toEqual([])
  })

  it('keeps unresolved concerns and orders comments newest first', () => {
    const model = bare({
      concerns: [
        { category: 'Performance', status: 'Observed', impact: 'Slow checkout.' },
        { category: 'Cost', status: 'Resolved', impact: 'Fixed.' },
        { category: 'Technical debt', status: 'Open question', impact: 'Who owns it?' },
      ],
      comments: [
        { id: 'c1', target: 'svc1', author: 'Ada', at: '2026-12-01T10:00:00Z', text: 'Earlier.' },
        { id: 'c2', target: 'svc1', author: 'Ben', at: '2026-12-03T10:00:00Z', text: 'Later.' },
      ],
      flows: [{ id: 'buy', name: 'Buy an order', steps: [] }],
    })
    const briefing = reviewBriefingOf(model)
    expect(briefing.unresolvedConcerns.map((one) => one.impact)).toEqual(['Slow checkout.', 'Who owns it?'])
    expect(briefing.comments.map((one) => one.id)).toEqual(['c2', 'c1'])
    expect(briefing.flows).toEqual([{ id: 'buy', name: 'Buy an order' }])
  })
})
