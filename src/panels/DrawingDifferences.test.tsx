import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { Model } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { ComparisonResult } from './ComparisonResult.tsx'
import { DrawingDifferences } from './DrawingDifferences.tsx'

const mine = () => model([{ ...node('svc1', 'service'), name: 'Orders API' }, { ...node('db1', 'database'), name: 'Orders DB' }], [edge('svc1', 'db1')])

const proposal = () => {
  const other = mine()
  other.nodes.push({ ...node('queue1', 'queue'), name: 'Order events' })
  other.nodes[1]!.props = { replicas: 3 }
  other.nodes[1]!.notes = 'Sized for the sale'
  other.edges.push({ ...edge('svc1', 'queue1'), label: 'order placed' })
  return other
}

const said = (other: Model) =>
  renderToStaticMarkup(<DrawingDifferences mine={mine()} other={other} packs={[core]} otherPacks={[core]} otherName="The proposal" />)
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')

describe('what is drawn differently', () => {
  it('names what only one diagram has and gives both values of what changed', () => {
    const text = said(proposal())

    expect(text).toContain('Only in The proposal 2 Order events (Queue)')
    expect(text).toContain('Orders API → Order events “order placed”')
    expect(text).toMatch(/In both, set differently 1 Orders DB Replicas: .+ here, 3 in The proposal Notes: differs/)
    expect(text).not.toContain('Only in this diagram')
  })

  it('names a block once when it still has the name of its type', () => {
    const other = mine()
    other.nodes.push({ ...node('queue1', 'queue'), name: 'Queue' })

    expect(said(other)).toContain('Only in The proposal 1 Queue ')
    expect(said(other)).not.toContain('(Queue)')
  })

  it('says so when nothing differs', () => {
    expect(said(mine())).toContain('Both diagrams have the same blocks and connections, with the same settings.')
  })

  it('is part of a comparison only when asked for, so deployed files keep their own list', () => {
    const result = (withDrawing: boolean) =>
      renderToStaticMarkup(<ComparisonResult mine={mine()} other={proposal()} packs={[core]} otherName="The proposal" withDrawing={withDrawing} />)

    expect(result(true)).toContain('What is drawn differently')
    expect(result(false)).not.toContain('What is drawn differently')
  })
})

it('compares peak load per instance without treating missing traffic as zero', () => {
  const current = mine()
  current.nodes[0]!.props = { requestsPerSecond: 1200 }
  const other = proposal()
  other.nodes[0]!.props = { requestsPerSecond: 1800, instances: 3 }
  const html = renderToStaticMarkup(<DrawingDifferences mine={current} other={other} packs={[core]} otherPacks={[core]} otherName="Growth plan" />)
  expect(html).toContain('1,200 req/s per instance')
  expect(html).toContain('1 instance (default)')
  expect(html).toContain('600 req/s per instance')
  expect(said(other)).toContain('Unknown req/s per instance')
  other.nodes[0]!.props.requestsPerSecond = 0
  expect(said(other)).toContain('0 req/s per instance')
})
