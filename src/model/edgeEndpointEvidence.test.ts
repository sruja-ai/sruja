import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { askedBy, edge, model, node } from '../testing/fixtures.ts'
import { parse } from './diagramReader.ts'
import { confirmEvidence } from './evidence.ts'
import { setEdgeLayout, updateEdge } from './ops.ts'
import { reconnectEdge } from './reconnectEdge.ts'
import type { Evidence, Model } from './types.ts'

const AT = '2026-12-01T00:00:00Z'
const SOURCE: Evidence = { origin: 'inferred', tool: 'sample importer', confidence: 0.6, at: AT }
const CONFIRMED: Evidence = { ...SOURCE, confirmedBy: 'Sam', confirmedAt: AT }

function connected(whole: Evidence = CONFIRMED): Model {
  return model(
    [node('a', 'service'), node('b', 'service'), node('c', 'service')],
    [
      {
        ...edge('a', 'b', { timeoutMs: 500, retries: 2 }, 'ab'),
        evidence: {
          '': whole,
          timeoutMs: CONFIRMED,
          retries: { origin: 'human', certainty: 'verified', confirmedBy: 'Ada', confirmedAt: AT, reviewHistory: [{ state: 'verified', count: 2, by: 'Ada', at: AT }] },
        },
      },
      { ...edge('b', 'c', {}, 'bc'), evidence: { '': CONFIRMED } },
    ],
  )
}

const evidenceOf = (drawing: Model) => drawing.edges[0]!.evidence!
const connectionQuestions = (drawing: Model) =>
  askedBy('core-unconfirmed-evidence', drawing).filter((finding) => finding.targetId === 'ab' && finding.propertyKey === '')

describe('the confirmation of a connection after its ends change', () => {
  it.each([
    ['one end moves', (drawing: Model) => updateEdge(drawing, 'ab', { to: 'c' })],
    ['its ends are swapped', (drawing: Model) => updateEdge(drawing, 'ab', { from: 'b', to: 'a' })],
    ['an end is dragged to another block', (drawing: Model) => reconnectEdge(drawing, 'ab', { from: 'a', to: 'c' })],
  ])('is dropped when %s, keeping its source and every other fact', async (_when, change) => {
    const before = connected()
    expect(connectionQuestions(before)).toHaveLength(0)

    const after = change(before)

    expect(evidenceOf(after)['']).toEqual(SOURCE)
    expect(evidenceOf(after).timeoutMs).toEqual(CONFIRMED)
    expect(evidenceOf(after).retries).toEqual({ origin: 'human', certainty: 'assumed', reviewHistory: evidenceOf(before).retries!.reviewHistory })
    expect(after.edges[1]).toBe(before.edges[1])
    expect(connectionQuestions(after)).toHaveLength(1)
    expect(evidenceOf(before)['']).toEqual(CONFIRMED)

    const reopened = await parse(JSON.parse(JSON.stringify(after)), [core])
    expect(reopened.ok && evidenceOf(reopened.model)).toEqual(evidenceOf(after))
    expect(connectionQuestions(confirmEvidence(after, 'ab', '', 'Lee', AT))).toHaveLength(0)
  })

  it('is not restored by moving the end back', () => {
    const back = updateEdge(updateEdge(connected(), 'ab', { to: 'c' }), 'ab', { to: 'b' })

    expect(evidenceOf(back)['']).toEqual(SOURCE)
  })

  it('reopens a verified connection as assumed, with its history', () => {
    const reviewHistory = [{ state: 'verified' as const, by: 'Sam', at: AT }]
    const after = updateEdge(connected({ ...CONFIRMED, certainty: 'verified', reviewHistory }), 'ab', { to: 'c' })

    expect(evidenceOf(after)['']).toEqual({ ...SOURCE, certainty: 'assumed', reviewHistory })
    expect(connectionQuestions(after)).toHaveLength(1)
  })

  it.each([
    ['the same ends', { from: 'a', to: 'b' }],
    ['a block that does not exist', { to: 'gone' }],
    ['the block at its other end', { to: 'a' }],
  ])('is kept by an edit to %s, which changes nothing', (_what, patch) => {
    const before = connected()

    expect(updateEdge(before, 'ab', patch)).toBe(before)
  })

  it.each([
    ['a label', (drawing: Model) => updateEdge(drawing, 'ab', { label: 'orders' })],
    ['a label with an end that is refused', (drawing: Model) => updateEdge(drawing, 'ab', { to: 'gone', label: 'orders' })],
    ['a line style', (drawing: Model) => updateEdge(drawing, 'ab', { line: 'curved' })],
    ['a manual route', (drawing: Model) => setEdgeLayout(drawing, 'ab', { from: { side: 'top', offset: 0.5 } })],
    ['another side of the same block', (drawing: Model) => reconnectEdge(drawing, 'ab', { from: 'a', to: 'b', toAnchor: { side: 'top', offset: 0.5 } })],
  ])('is kept by %s', (_what, change) => {
    const before = connected()
    const after = change(before)

    expect(after).not.toBe(before)
    expect(evidenceOf(after)).toEqual(evidenceOf(before))
  })
})
