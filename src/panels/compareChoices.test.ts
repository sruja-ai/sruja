import { describe, expect, it } from 'vitest'
import type { DiagramSummary } from '../io/storage.ts'
import { node, savedWith, stored, systemRecord } from '../testing/fixtures.ts'
import { comparableDiagrams } from './compareChoices.ts'

/** A system three levels deep beside its copy and an unrelated diagram. `orders` also has a sibling of `api` inside it. */
const saved = savedWith(
  [
    stored('orders', 'Orders', [node('api', 'service'), node('billing', 'service')], { systemId: 'one' }),
    stored('api', 'Orders API, inside', [node('handler', 'service')], { systemId: 'one', parent: { diagramId: 'orders', blockId: 'api' } }),
    stored('billing', 'Billing, inside', [], { systemId: 'one', parent: { diagramId: 'orders', blockId: 'billing' } }),
    stored('handler', 'Handler, inside', [], { systemId: 'one', parent: { diagramId: 'api', blockId: 'handler' } }),
    stored('copy', 'Orders (2)', [node('api', 'service')], { systemId: 'two' }),
    stored('copy-api', 'Orders API, inside', [], { systemId: 'two', parent: { diagramId: 'copy', blockId: 'api' } }),
    stored('payments', 'Payments', [], { systemId: 'three' }),
  ],
  { systems: { one: systemRecord('one', 'Orders', 'orders'), two: systemRecord('two', 'Orders (2)', 'copy'), three: systemRecord('three', 'Payments', 'payments') } },
)
const listing: DiagramSummary[] = saved.diagrams.map(({ id, name, savedAt }) => ({ id, name, savedAt }))
const offered = (openId: string, from = saved, markedId?: string) => comparableDiagrams(listing, from, openId, markedId).map((diagram) => diagram.id)

describe('the diagrams offered for a comparison', () => {
  it('leaves out every diagram inside the open one, and keeps copies and unrelated diagrams', () => {
    expect(offered('orders')).toEqual(['copy', 'copy-api', 'payments'])
  })

  it('leaves out the diagrams above the open one, at every level', () => {
    expect(offered('handler')).toEqual(['billing', 'copy', 'copy-api', 'payments'])
    expect(offered('api')).toEqual(['billing', 'copy', 'copy-api', 'payments'])
  })

  it('leaves out a named view of a block, from the diagram that names it and from the view', () => {
    const withView = {
      ...saved,
      diagrams: saved.diagrams.map((diagram) =>
        diagram.id === 'orders' ? { ...diagram, model: { ...diagram.model, nodes: [{ ...node('api', 'service'), views: [{ diagram: 'payments', label: 'Deployment' }] }] } } : diagram,
      ),
    }
    expect(offered('orders', withView)).toEqual(['copy', 'copy-api'])
    expect(offered('payments', withView)).not.toContain('orders')
  })

  it('keeps the one that is already marked on the canvas, wherever it is', () => {
    expect(offered('orders', saved, 'api')).toEqual(['api', 'copy', 'copy-api', 'payments'])
  })

  it('offers every other diagram when the saved diagrams cannot be read', () => {
    expect(comparableDiagrams(listing, undefined, 'orders')).toHaveLength(listing.length - 1)
  })
})
