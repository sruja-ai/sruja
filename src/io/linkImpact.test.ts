import { describe, expect, it } from 'vitest'
import { edge, model, node, stored } from '../testing/fixtures.ts'
import type { ModelEdge, ModelNode } from '../model/types.ts'
import { linkImpactOf } from './linkImpact.ts'
import type { StoredDiagram } from './storage.ts'

const URL = 'https://tracker.example.com/item/42'
const externalLinks = [{ url: URL }]
const call = { interaction: 'call', call: 'sync' }

const diagram = (id: string, nodes: ModelNode[], edges: ModelEdge[], over: Partial<StoredDiagram> = {}): StoredDiagram => ({ ...stored(id, `${id} diagram`, nodes, { systemId: 's1', ...over }), model: model(nodes, edges) })

/** Storefront calls Orders, Orders calls Payments, and Reports reads Payments. */
const nodes = (linked: string[]): ModelNode[] => ['Storefront', 'Orders', 'Payments', 'Reports'].map((name) => ({ ...node(name, 'service'), name, ...(linked.includes(name) ? { externalLinks } : {}) }))
const edges = (linked: string[] = []): ModelEdge[] =>
  [['Storefront', 'Orders'], ['Orders', 'Payments'], ['Reports', 'Payments']].map(([from, to]) => {
    const one = edge(from!, to!, call)
    return { ...one, id: `${from}-${to}`, ...(linked.includes(`${from}-${to}`) ? { externalLinks } : {}) }
  })

const said = (diagrams: StoredDiagram[], openId = 'main') => {
  const { linked, dependents } = linkImpactOf(diagrams, openId, URL)
  return { linked: linked.map((place) => `${place.name} in ${place.diagramName}`), dependents: dependents.map((path) => [...path.steps.map((step) => step.name), path.reaches].join(' → ')) }
}

describe('what a link touches', () => {
  it('keeps where the link is apart from what depends on it, with the path to the linked block', () => {
    expect(said([diagram('main', nodes(['Payments']), edges())])).toEqual({
      linked: ['Payments in main diagram'],
      dependents: ['Orders → Payments', 'Reports → Payments', 'Storefront → Orders → Payments'],
    })
  })

  it('never lists a linked block as a dependent, and names the nearest linked block', () => {
    expect(said([diagram('main', nodes(['Orders', 'Payments']), edges())])).toEqual({
      linked: ['Orders in main diagram', 'Payments in main diagram'],
      dependents: ['Storefront → Orders', 'Reports → Payments'],
    })
  })

  it('follows a linked connection from the block that calls, and leaves the other callers out', () => {
    expect(said([diagram('main', nodes([]), edges(['Orders-Payments']))])).toEqual({
      linked: ['Orders → Payments in main diagram'],
      dependents: ['Orders → Orders → Payments', 'Storefront → Orders → Orders → Payments'],
    })
  })

  it('lists the caller of a linked connection once when it depends on a linked block too, and not when it is linked itself', () => {
    const drawn = (linked: string[]) => [diagram('main', nodes(linked), [...edges(), { ...edge('Orders', 'Reports', call), id: 'Orders-Reports', externalLinks }])]
    expect(said(drawn(['Payments'])).dependents).toEqual(['Orders → Payments', 'Reports → Payments', 'Storefront → Orders → Payments'])
    expect(said(drawn(['Payments', 'Orders'])).dependents).toEqual(['Storefront → Orders', 'Reports → Payments'])
  })

  it('finds the consumer of a linked queue, and of a linked connection to it', () => {
    const drawn = (linked: string[], connection: object) => [diagram('main', nodes(linked), [{ ...edge('Orders', 'Reports', { interaction: 'takes' }), id: 'takes', ...connection }])]
    expect(said(drawn(['Orders'], {})).dependents).toEqual(['Reports → Orders'])
    expect(said(drawn(['Reports'], {})).dependents).toEqual([])
    expect(said(drawn([], { externalLinks })).dependents).toEqual(['Reports → Orders → Reports'])
  })

  it('tells linked blocks of one name apart, the way the places are listed', () => {
    const twins = [{ ...node('p1', 'service'), name: 'Payments', externalLinks }, { ...node('p2', 'service'), name: 'Payments', externalLinks }, node('caller', 'service')]
    const { linked, dependents } = said([diagram('main', twins, [edge('caller', 'p2', call)])])
    expect(linked).toEqual(['Payments (p1) in main diagram', 'Payments (p2) in main diagram'])
    expect(dependents).toEqual([expect.stringMatching(/ → Payments \(p2\)$/)])
  })

  it('names the diagram of a linked block when another diagram has one of the same name', () => {
    const payments = { ...node('payments', 'service'), name: 'Payments', externalLinks }
    const inside = (over: Partial<StoredDiagram>) => diagram('inside', [payments, node('batch', 'job')], [edge('batch', 'payments', call)], over)
    const main = diagram('main', nodes(['Payments']), [])
    expect(said([main, inside({})]).dependents).toEqual([expect.stringMatching(/ → Payments in inside diagram$/)])
    const sameName = said([main, inside({ name: 'main diagram' })])
    expect(sameName.linked).toEqual(['Payments in main diagram (main)', 'Payments in main diagram (inside)'])
    expect(sameName.dependents).toEqual([expect.stringMatching(/ → Payments in main diagram \(inside\)$/)])
  })

  it('calls a linked original and its linked stand-in by the name of the original', () => {
    const copy = { ...node('copy', 'service'), name: 'Payments', standIn: { diagram: 'main', block: 'Payments' }, externalLinks }
    const inside = diagram('inside', [copy], [])
    expect(said([inside, diagram('main', nodes(['Payments']), [edge('Orders', 'Payments', call)])]).dependents).toEqual(['Orders → Payments in main diagram'])
  })

  it('looks in every diagram of the system and in no other system', () => {
    const inside = diagram('inside', [{ ...node('ledger', 'service'), name: 'Ledger', externalLinks }, { ...node('batch', 'job'), name: 'Batch' }], [edge('batch', 'ledger', call)])
    const other = diagram('other', nodes(['Orders']), edges(), { systemId: 's2' })
    const { linked, dependents } = said([diagram('main', nodes(['Payments']), edges()), inside, other])

    expect(linked).toEqual(['Payments in main diagram', 'Ledger in inside diagram'])
    expect(dependents).toContain('Batch → Ledger')
  })

  it('ends when the connections go round', () => {
    const round = [...edges(), { ...edge('Payments', 'Storefront', call), id: 'back' }]
    expect(said([diagram('main', nodes(['Payments']), round)]).dependents).toEqual(['Orders → Payments', 'Reports → Payments', 'Storefront → Orders → Payments'])
  })

  it('has no dependents for a link on the diagram or a scenario alone', () => {
    const main = diagram('main', nodes([]), edges())
    main.model = { ...main.model, externalLinks, flows: [{ id: 'f1', name: 'Pay', steps: [], externalLinks }] }
    expect(said([main])).toEqual({ linked: ['The diagram itself in main diagram', 'Scenario: Pay in main diagram'], dependents: [] })
  })
})
