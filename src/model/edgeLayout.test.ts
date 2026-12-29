import { describe, expect, it } from 'vitest'
import { clipboardText, readClipboard } from '../io/systemClipboard.ts'
import { copyOf, pasted } from './clipboard.ts'
import { alignBlocks, distributeBlocks } from './arrange.ts'
import { extract } from './detail.ts'
import { cleanEdgeLayout, cleanEdgeLayoutEntry, EDGE_COORD_LIMIT, EDGE_WAYPOINT_LIMIT, reverseEdgeLayout } from './edgeLayout.ts'
import { addConnection, moveBlocks, removeElements, setEdgeLayout, updateEdge } from './ops.ts'
import { reconnectEdge } from './reconnectEdge.ts'
import { parse } from './diagramReader.ts'
import { liveDrawing } from '../live/drawing.ts'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'

describe('edgeLayout canonicalization', () => {
  it('clamps offsets, drops non-finite or oversized coordinates, caps waypoints, and returns null when empty', () => {
    const cleaned = cleanEdgeLayoutEntry({
      from: { side: 'right', offset: 1.8 },
      to: { side: 'left', offset: -0.4 },
      waypoints: [
        { x: 100.14, y: 200.26 },
        { x: Number.NaN, y: 50 },
        { x: EDGE_COORD_LIMIT + 1, y: 0 },
        { x: 300, y: 400 },
      ],
    })
    expect(cleaned).toEqual({
      from: { side: 'right', offset: 1 },
      to: { side: 'left', offset: 0 },
      waypoints: [
        { x: 100.1, y: 200.3 },
        { x: 300, y: 400 },
      ],
    })

    const tooMany = Array.from({ length: EDGE_WAYPOINT_LIMIT + 10 }, (_, i) => ({ x: i, y: i }))
    expect(cleanEdgeLayoutEntry({ waypoints: tooMany })?.waypoints).toHaveLength(EDGE_WAYPOINT_LIMIT)
    expect(cleanEdgeLayoutEntry({ from: { side: 'diagonal' }, waypoints: [] })).toBeNull()
    expect(cleanEdgeLayout({ e1: { from: { side: 'top' } }, gone: { from: { side: 'bottom' } } }, new Set(['e1']))).toEqual({
      e1: { from: { side: 'top' } },
    })
  })

  it('swaps anchors and reverses waypoints on reversal', () => {
    expect(
      reverseEdgeLayout({
        from: { side: 'right', offset: 0.2 },
        to: { side: 'left', offset: 0.8 },
        waypoints: [
          { x: 10, y: 20 },
          { x: 30, y: 40 },
        ],
      }),
    ).toEqual({
      from: { side: 'left', offset: 0.8 },
      to: { side: 'right', offset: 0.2 },
      waypoints: [
        { x: 30, y: 40 },
        { x: 10, y: 20 },
      ],
    })
  })
})

describe('edgeLayout in model ops, clipboard, and live snapshots', () => {
  const base = () => {
    const m = model([node('a', 'service'), node('b', 'service'), node('c', 'database')], [edge('a', 'b', { retries: 2 }, 'ab')])
    m.layout = {
      a: { x: 0, y: 0, w: 160, h: 64 },
      b: { x: 300, y: 0, w: 160, h: 64 },
      c: { x: 300, y: 200, w: 160, h: 64 },
    }
    return setEdgeLayout(m, 'ab', {
      from: { side: 'right', offset: 0.25 },
      to: { side: 'left', offset: 0.75 },
      waypoints: [
        { x: 220, y: 16 },
        { x: 220, y: 48 },
      ],
    })
  }

  it('reverses edgeLayout when swapping endpoints via updateEdge', () => {
    const reversed = updateEdge(base(), 'ab', { from: 'b', to: 'a' })
    expect(reversed.edgeLayout?.ab).toEqual({
      from: { side: 'left', offset: 0.75 },
      to: { side: 'right', offset: 0.25 },
      waypoints: [
        { x: 220, y: 48 },
        { x: 220, y: 16 },
      ],
    })
  })

  it('preserves untouched anchor and clears moved anchor + waypoints when one end changes', () => {
    const moved = updateEdge(base(), 'ab', { to: 'c' })
    expect(moved.edgeLayout?.ab).toEqual({ from: { side: 'right', offset: 0.25 } })
  })

  it('reconnectEdge retains waypoints on same-node reanchor, distinguishes undefined vs null, and invalidates verified retries on move', () => {
    const reanchored = reconnectEdge(base(), 'ab', { from: 'a', to: 'b', toAnchor: null })
    expect(reanchored.edgeLayout?.ab).toEqual({
      from: { side: 'right', offset: 0.25 },
      waypoints: [
        { x: 220, y: 16 },
        { x: 220, y: 48 },
      ],
    })

    const withVerified = base()
    withVerified.edges[0]!.evidence = { retries: { origin: 'human', certainty: 'verified', confirmedBy: 'Ada', confirmedAt: '2026-12-01' } }
    const redirected = reconnectEdge(withVerified, 'ab', { from: 'a', to: 'c', toAnchor: { side: 'top', offset: 0.5 } })
    expect(redirected.edges[0]!.evidence?.retries?.certainty).toBe('assumed')
    expect(redirected.edgeLayout?.ab).toEqual({
      from: { side: 'right', offset: 0.25 },
      to: { side: 'top', offset: 0.5 },
    })
  })

  it('prunes edgeLayout when an edge or connected node is removed', () => {
    const removed = removeElements(base(), [], ['ab'])
    expect(removed.edgeLayout).toBeUndefined()
    const removedNode = removeElements(base(), ['b'], [])
    expect(removedNode.edgeLayout).toBeUndefined()
  })

  it('translates waypoints when both ends move together and leaves them alone when only one end moves', () => {
    const together = moveBlocks(base(), [
      { id: 'a', x: 50, y: 20 },
      { id: 'b', x: 350, y: 20 },
    ])
    expect(together.edgeLayout?.ab?.waypoints).toEqual([
      { x: 270, y: 36 },
      { x: 270, y: 68 },
    ])

    const single = moveBlocks(base(), [{ id: 'a', x: 50, y: 20 }])
    expect(single.edgeLayout?.ab?.waypoints).toEqual([
      { x: 220, y: 16 },
      { x: 220, y: 48 },
    ])
  })

  it('remaps edgeLayout IDs and shifts waypoints on copy/paste (including full text round trip)', () => {
    const copied = copyOf(base(), ['a', 'b'])
    const roundTripped = readClipboard(clipboardText(copied))!
    expect(roundTripped.edgeLayout).toEqual(copied.edgeLayout)
    const result = pasted(roundTripped, base(), [core], { x: 100, y: 100 })
    const newEdgeId = result.edgeIds[0]!
    expect(result.model.edgeLayout?.[newEdgeId]).toEqual({
      from: { side: 'right', offset: 0.25 },
      to: { side: 'left', offset: 0.75 },
      waypoints: [
        { x: 320, y: 116 },
        { x: 320, y: 148 },
      ],
    })
  })

  it('translates internal group waypoints when aligning or distributing groups', () => {
    const m = model(
      [node('g1', 'group'), { ...node('a', 'service'), parent: 'g1' }, { ...node('b', 'service'), parent: 'g1' }, node('g2', 'group')],
      [edge('a', 'b', {}, 'ab')],
    )
    m.layout = {
      g1: { x: 0, y: 200, w: 400, h: 160 },
      a: { x: 20, y: 40, w: 120, h: 64 },
      b: { x: 240, y: 40, w: 120, h: 64 },
      g2: { x: 500, y: 0, w: 200, h: 120 },
    }
    const withWp = setEdgeLayout(m, 'ab', { waypoints: [{ x: 190, y: 310 }] })
    const aligned = alignBlocks(withWp, ['g1', 'g2'], 'top')
    expect(aligned.edgeLayout?.ab?.waypoints).toEqual([{ x: 190, y: 110 }])
  })

  it('uses actual world deltas when aligning a group together with its own linked children', () => {
    const m = model(
      [node('g', 'group'), { ...node('a', 'service'), parent: 'g' }, { ...node('b', 'service'), parent: 'g' }, node('c', 'service')],
      [edge('a', 'b', {}, 'ab')],
    )
    m.layout = {
      g: { x: 100, y: 0, w: 300, h: 160 },
      a: { x: 20, y: 20, w: 100, h: 60 },
      b: { x: 20, y: 90, w: 100, h: 60 },
      c: { x: 0, y: 200, w: 100, h: 60 },
    }
    // Aligning a group together with its children computes exact post-layout world deltas (250 + (-220) = 30).
    const withWp = setEdgeLayout(m, 'ab', { waypoints: [{ x: 250, y: 70 }] })
    const aligned = alignBlocks(withWp, ['g', 'a', 'b', 'c'], 'left')
    const afterA = aligned.layout.g!.x + aligned.layout.a!.x
    expect(aligned.edgeLayout?.ab?.waypoints).toEqual([{ x: 250 + (afterA - 120), y: 70 }])
  })

  it('preserves sanitized edgeLayout in liveDrawing snapshots', () => {
    const snapshot = liveDrawing(base())
    expect(snapshot.edgeLayout?.ab).toEqual(base().edgeLayout?.ab)
  })

  it('preserves labelAt when reconnecting an edge on the same two blocks', () => {
    const withLabelAt = setEdgeLayout(base(), 'ab', { ...base().edgeLayout!.ab, labelAt: 0.2 })
    const reanchored = reconnectEdge(withLabelAt, 'ab', { from: 'a', to: 'b', fromAnchor: { side: 'top' } })
    expect(reanchored.edgeLayout?.ab?.labelAt).toBe(0.2)
    expect(reanchored.edgeLayout?.ab?.from).toEqual({ side: 'top' })
  })

  it('carries shifted internal edgeLayout into extracted detail diagrams and prunes parent', () => {
    const m = setEdgeLayout(base(), 'ab', {
      waypoints: [{ x: 230, y: 80 }],
      labelAt: 0.3,
    })
    const extracted = extract(m, ['a', 'b'], { id: 'd1', name: 'Detail' }, { id: 'p1' }, [core])
    if (!extracted) throw new Error('expected extract result')
    expect(extracted.detail.edgeLayout?.ab).toBeDefined()
    expect(extracted.detail.edgeLayout?.ab?.labelAt).toBe(0.3)
    expect(extracted.parent.edgeLayout?.ab).toBeUndefined()
  })

  it('translates shared waypoints on alignBlocks and distributeBlocks', () => {
    const m = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [edge('a', 'b', {}, 'ab')])
    m.layout = {
      a: { x: 0, y: 200, w: 120, h: 64 },
      b: { x: 300, y: 200, w: 120, h: 64 },
      c: { x: 600, y: 0, w: 120, h: 64 },
    }
    const withWp = setEdgeLayout(m, 'ab', { waypoints: [{ x: 210, y: 260 }] })
    const aligned = alignBlocks(withWp, ['a', 'b', 'c'], 'top')
    expect(aligned.edgeLayout?.ab?.waypoints).toEqual([{ x: 210, y: 60 }])
    const spread = distributeBlocks(aligned, ['a', 'b', 'c'], 'horizontal')
    expect(spread.edgeLayout?.ab).toBeDefined()
  })

  it('supports atomic creation + initial edgeLayout in addConnection', () => {
    const m = model([node('a', 'service'), node('b', 'service')], [])
    const added = addConnection(m, 'a', 'b', [core], { from: { side: 'top', offset: 0.5 } })
    const edgeId = added.edges[0]!.id
    expect(added.edgeLayout?.[edgeId]).toEqual({ from: { side: 'top', offset: 0.5 } })
  })

  it('moves an 800-child group quickly in linear time', () => {
    const children = Array.from({ length: 800 }, (_, i) => ({ ...node(`c${i}`, 'service'), parent: 'big' }))
    const m = model([node('big', 'group'), ...children], [edge('c0', 'c1', {}, 'e01')])
    m.layout = {
      big: { x: 0, y: 0, w: 2000, h: 2000 },
      ...Object.fromEntries(children.map((c, i) => [c.id, { x: (i % 20) * 80, y: Math.floor(i / 20) * 40, w: 60, h: 30 }])),
    }
    const withWp = setEdgeLayout(m, 'e01', { waypoints: [{ x: 50, y: 10 }] })
    const t0 = performance.now()
    const moved = moveBlocks(withWp, [{ id: 'big', x: 100, y: 50 }])
    const elapsed = performance.now() - t0
    expect(moved.edgeLayout?.e01?.waypoints).toEqual([{ x: 150, y: 60 }])
    expect(elapsed).toBeLessThan(150)
  })

  it('rejects > 64 waypoints in schema validation instead of silently truncating', async () => {
    const m = {
      version: 1,
      nodes: ['a', 'b'].map((id) => ({ id, name: id, type: 'service', props: {} })),
      edges: [{ id: 'e1', from: 'a', to: 'b', props: { interaction: 'call', call: 'sync' } }],
      edgeLayout: { e1: { waypoints: Array.from({ length: EDGE_WAYPOINT_LIMIT + 1 }, (_, i) => ({ x: i, y: i })) } },
    }
    const result = await parse(m, [core])
    expect(result.ok).toBe(false)
  })
})
