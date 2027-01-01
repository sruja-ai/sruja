import { describe, expect, it } from 'vitest'
import { emptyModel } from '../model/defaults.ts'
import type { Model } from '../model/types.ts'
import { revisionDiff } from './revisionDiff.ts'

function drawing(): Model {
  return {
    ...emptyModel(),
    nodes: [
      { id: 'a', type: 'service', name: 'API', props: { zone: 'secret', tags: [1, 2] } },
      { id: 'b', type: 'database', name: 'Store', props: {} },
    ],
    layout: { a: { x: 10, y: 5, w: 200, h: 64 } },
    edges: [{ id: 'link', from: 'a', to: 'b', props: {}, label: 'Writes' }],
  }
}

describe('revision restore preview', () => {
  it('compares JSON values and preserves the inputs', () => {
    const before = drawing()
    const after = drawing()
    after.nodes[0]!.props = { tags: [1, 2], zone: 'secret' }
    expect(revisionDiff(before, after)).toEqual({ rows: [], other: [] })
    expect(before).toEqual(drawing())
  })

  it('counts a renamed, resized and reconfigured block once, without exposing private fields', () => {
    const after = drawing()
    Object.assign(after.nodes[0]!, {
      name: 'Gateway', parent: 'group', locked: true, notes: 'secret', props: { zone: 'new secret', tags: [1, 2] },
      evidence: { zone: { origin: 'human', actor: 'secret' } },
      about: { docs: 'https://secret' },
    })
    after.layout.a = { x: 12, y: 5, w: 230, h: 64 }
    const diff = revisionDiff(drawing(), after)
    expect(diff.rows).toEqual([{ id: 'a', kind: 'block', change: 'changed', label: 'Gateway',
      details: expect.arrayContaining(['API → Gateway', 'Position (10, 5) → (12, 5)', 'Size 200 × 64 → 230 × 64', 'Group', 'Locked', 'Notes', 'About', 'Evidence', 'Settings · zone']) }])
    expect(JSON.stringify(diff)).not.toContain('secret')
  })

  it('labels additions from the selected drawing and removals from the open drawing', () => {
    const after = drawing()
    after.nodes[1]!.id = 'c'
    after.edges = [{ id: 'read', from: 'c', to: 'a', props: {} }]
    expect(revisionDiff(drawing(), after).rows.map(row => [row.change, row.id, row.label])).toEqual([
      ['added', 'c', 'Store'], ['removed', 'b', 'Store'],
      ['added', 'read', 'Store → API'], ['removed', 'link', 'API → Store “Writes”'],
    ])
  })

  it('tracks rerouted, reversed and relabelled connections without creating duplicate rows', () => {
    const after = drawing()
    after.edges[0] = { id: 'link', from: 'b', to: 'a', label: 'https://secret', props: {}, line: 'straight' }
    after.edgeLayout = { link: { labelAt: 0.3 } }
    expect(revisionDiff(drawing(), after).rows).toEqual([
      { id: 'link', kind: 'connection', label: 'Store → API “[link]”', change: 'changed',
        details: expect.arrayContaining(['Previously API → Store', 'Label', 'Line style', 'Routing']) },
    ])
  })

  it('reports a layout-only edit and separately lists changes outside blocks and connections', () => {
    const after = drawing()
    after.nodes.reverse()
    after.layout.a!.x++
    after.dismissed = ['private issue']
    after.futureData = { confidential: true }
    const result = revisionDiff(drawing(), after)
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0]?.details).toEqual(['Position (10, 5) → (11, 5)'])
    expect(result.other).toEqual(['Block order', 'Dismissed questions', 'Other diagram settings'])
  })

  it('keeps freeform note bodies out of summaries', () => {
    const before = drawing()
    before.nodes.push({ id: 'n', type: 'note', name: 'private', props: {} })
    const after = structuredClone(before)
    after.nodes[2]!.name = 'secret'
    expect(revisionDiff(before, after).rows).toEqual([
      { id: 'n', kind: 'block', label: 'Note', details: ['Note text'], change: 'changed' },
    ])
  })
})
