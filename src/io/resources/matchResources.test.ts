import { describe, expect, it } from 'vitest'
import { core } from '../../packs/core/manifest.ts'
import { model, node } from '../../testing/fixtures.ts'
import { confirmResourceMatch } from '../../model/resourceMatches.ts'
import type { Model, ResourceMatch } from '../../model/types.ts'
import { TooManyCandidates, matchResources } from './matchResources.ts'
import { compareResourceInventory } from './resourceComparison.ts'
import { RESOURCE_INVENTORY_FORMAT } from './resourceInventory.ts'
import type { InventoryResource, ResourceInventory } from './resourceInventory.ts'
import { RESOURCE_MAPPING_FORMAT } from './resourceMapping.ts'
import type { ResourceMapping } from './resourceMapping.ts'
import { resourceMatchLines } from './resourceMatchLines.ts'

const OBSERVED = '2026-12-24T08:00:00Z'
const ID = ' ledger/Étage:007 '
const ledger = { ...node('ledger', 'ledgerStore', { replicas: 2 }), name: 'Orders Ledger' }
const diagrams = (nodes = [ledger]): Model => ({ ...model(nodes), blocks: [{
  type: 'ledgerStore', label: 'Ledger store', colour: '#005566', category: 'Acme', extends: 'database',
  defaults: { tier: 'silver' }, props: [{ key: 'tier', label: 'Tier', type: 'enum', options: [{ value: 'gold', label: 'Gold' }, { value: 'silver', label: 'Silver' }] }],
}] })
const mapping: ResourceMapping = {
  schemaVersion: RESOURCE_MAPPING_FORMAT, id: 'acme', name: 'Acme', version: '1',
  resources: [{ resource: 'acme/ledger', block: 'ledgerStore', fields: [
    { from: 'class', to: 'tier', values: { high: 'gold', standard: 'silver' } }, { from: 'copies', to: 'replicas' },
  ] }],
}
const resource = (id: string, name = 'orders-ledger'): InventoryResource => ({ id, name, type: 'acme/ledger' })
const snapshot = (resources: InventoryResource[], options: Partial<ResourceInventory> = {}): ResourceInventory => ({
  schemaVersion: RESOURCE_INVENTORY_FORMAT, source: 'acme', environment: 'prod', observedAt: OBSERVED, resources, ...options,
})
const binding = (resourceId = ID, options: Partial<ResourceMatch> = {}): ResourceMatch => ({
  source: 'acme', environment: 'prod', resourceId, block: ledger.id, name: 'orders-ledger', observedAt: OBSERVED, revision: 'r1', ...options,
})
const match = (inventory: ResourceInventory, bindings: ResourceMatch[] = [], options: Partial<Parameters<typeof matchResources>[0]> = {}) =>
  matchResources({ model: diagrams(), packs: [core], mapping, inventory, bindings, now: Date.parse(OBSERVED), maxAgeDays: 30, ...options })

describe('matchResources', () => {
  it('stops when split names give more candidates than a report can hold', () => {
    const many = Array.from({ length: 5000 }, (_, n) => n)
    const nodes = many.map((n) => ({ ...ledger, id: `l${n}` }))
    const gone = many.map((n) => binding(`gone-${n}`, { block: `l${n}`, name: 'Ledger' }))
    const renamed = many.map((n) => resource(`new-${n}`, `Ledger-${n}`))
    const inventory = snapshot(renamed)
    const model = { ...diagrams(nodes), resourceMatches: gone }
    expect(() => match(inventory, gone, { model })).toThrow(TooManyCandidates)
    expect(compareResourceInventory({ model, packs: [core], mapping, inventory })).toEqual({ kind: 'oversized' })
    const { ambiguous } = match(snapshot(renamed.slice(0, 3)), gone, { model: diagrams(nodes) })
    expect(ambiguous.map(({ candidates }) => candidates.length)).toEqual([5000, 5000, 5000])
  })

  it('keeps identical names and IDs in different environments and sources apart', () => {
    const resources = [resource(ID)]
    const elsewhere = [binding(ID, { block: 'elsewhere', environment: 'stage', observedAt: '2027-01-01T00:00:00Z' }), binding(ID, { block: 'other-source', source: 'another' })]
    const prod = match(snapshot(resources), elsewhere)
    expect(prod.proposed.map(({ block }) => block.id)).toEqual(['ledger'])
    expect(prod.bindingProblems).toEqual([])
    expect(prod.freshness.status).toBe('current')
    const stage = match(snapshot(resources, { environment: 'stage' }), [binding()])
    expect(stage.proposed).toEqual(prod.proposed)
    expect(stage.matched).toEqual([])
    expect(match(snapshot(resources), [binding(), ...elsewhere]).matched.map(({ resource }) => resource.id)).toEqual([ID])
  })

  it('keeps the exact ID through a rename and compares translated, inherited and missing properties', () => {
    const renamed = { ...resource(ID, 'Ledger v2'), attributes: { class: 'high' } }
    const result = match(snapshot([renamed]), [binding()])
    expect(result.matched).toEqual([{
      resource: resource(ID, 'Ledger v2'), block: ledgerRef(), nameChange: { from: 'orders-ledger', to: 'Ledger v2' },
      properties: [
        { attribute: 'copies', property: 'replicas', status: 'notStated' },
        { attribute: 'class', property: 'tier', status: 'different', inventory: 'gold', diagram: 'silver' },
      ],
    }])
    const equal = { ...renamed, attributes: { copies: 2, class: 'standard' } }
    expect(match(snapshot([equal]), [binding()]).matched[0]?.properties).toEqual([])
    expect(result.proposed).toEqual([])
  })

  it.each([true, false])('keeps an absent or unknown binding alongside both unconfirmed split resources (%s)', (complete) => {
    const resources = [resource('west', 'orders-ledger-west'), resource('east', 'Orders Ledger East')]
    const inventory = snapshot(resources, { complete })
    const result = match(inventory, [binding()])
    expect(result[complete ? 'absent' : 'unknown']).toEqual([{ block: ledgerRef(), resourceId: ID }])
    expect(result.ambiguous).toEqual(resources.toReversed().map((resource) => ({ resources: [resource], candidates: [ledgerRef()] })))
    expect(result.matched).toEqual([])
    expect(result.proposed).toEqual([])
    expect(resourceMatchLines(result, inventory).join('\n')).not.toMatch(/\b(deleted|compliant|passed)\b/i)
  })

  it('keeps a split open until the new resource IDs are confirmed explicitly', () => {
    const resources = [resource('west', 'orders-ledger-west'), resource('east', 'Orders Ledger East')]
    const inventory = snapshot(resources, { complete: true })
    const saved = confirmResourceMatch(diagrams(), binding())
    const compare = (model: Model) => match(inventory, model.resourceMatches, { model })
    const first = compare(saved)
    expect(first.ambiguous).toHaveLength(2)
    expect(first.matched).toEqual([])
    const oneConfirmed = confirmResourceMatch(saved, binding('east', { name: 'Orders Ledger East' }))
    expect(compare(oneConfirmed).ambiguous).toHaveLength(1)
    const bothConfirmed = confirmResourceMatch(oneConfirmed, binding('west', { name: 'orders-ledger-west' }))
    expect(compare(bothConfirmed).matched.map(({ resource }) => resource.id)).toEqual(['east', 'west'])
    expect(compare(bothConfirmed).ambiguous).toEqual([])
    expect(compare(bothConfirmed).absent).toEqual([{ block: ledgerRef(), resourceId: ID }])
  })

  it('shows every competing block and resource even when different resource types share a mapped block type', () => {
    const second = { ...ledger, id: 'ledger-2', name: 'orders_ledger' }
    const alternate = { ...resource('b'), type: 'acme/alternate' }
    const options = { model: diagrams([second, ledger]), mapping: { ...mapping, resources: [...mapping.resources, { resource: alternate.type, block: 'ledgerStore' }] } }
    const first = resource('a')
    const result = match(snapshot([alternate, first], { complete: true }), [], options)
    expect(result.ambiguous).toEqual([{ resources: [first, alternate], candidates: [ledgerRef(), { ...ledgerRef(), id: second.id, name: second.name }] }])
    expect(match(snapshot([alternate, first]), [], { ...options, model: diagrams() }).ambiguous[0]?.resources).toEqual([first, alternate])
    expect(match(snapshot([first]), [], options).ambiguous[0]?.candidates).toHaveLength(2)
    expect(result.proposed).toEqual([])
    expect(result.absent).toEqual([])
  })

  it('keeps letters outside ASCII in names used for proposals', () => {
    const drawing = diagrams([{ ...ledger, name: '台帳 7' }, { ...ledger, id: 'other', name: '營業 7' }])
    const result = match(snapshot([resource(ID, '台帳-7')]), [], { model: drawing })
    expect(result.proposed.map(({ block }) => block.id)).toEqual(['ledger'])
    expect(result.unknown.map(({ block }) => block.id)).toEqual(['other'])
  })

  it('counts missing providers, reports undrawn resources, and keeps partial blocks unknown', () => {
    const alternate = { ...resource('a-other'), type: 'another-provider' }
    const alone = resource('missing', 'undrawn')
    const result = match(snapshot([alternate, { ...alternate, id: 'other' }, alone]))
    expect(result.unmappedTypes).toEqual([{ type: 'another-provider', count: 2 }])
    expect(result.notInDiagram).toEqual([alone])
    expect(result.unknown).toEqual([{ block: ledgerRef() }])
    expect(result.absent).toEqual([])
  })

  it('accounts for several scoped bindings even when one disappears and a block type is no longer mapped', () => {
    const others = [binding('two'), binding('three')]
    const result = match(snapshot([resource(ID), resource('two')], { complete: true }), [binding(), ...others])
    expect(result.matched.map(({ resource }) => resource.id)).toEqual([ID, 'two'])
    expect(result.absent).toEqual([{ block: ledgerRef(), resourceId: 'three' }])
    const missing = match(snapshot([]), [binding()], { mapping: { ...mapping, resources: [] } })
    expect(missing.unknown).toEqual([{ block: ledgerRef(), resourceId: ID }])
  })

  it('reports missing, retyped, excluded and conflicting bindings without rebinding their resources', () => {
    const retyped = { ...node('retyped', 'queue'), name: ledger.name }
    const standIn = { ...ledger, id: 'stand', standIn: true }
    const formerly = ['conflict', 'missing', 'retyped', 'stand']
    const bindings = [binding('missing', { block: 'gone' }), binding('retyped', { block: retyped.id }), binding('stand', { block: standIn.id }), binding('conflict'), binding('conflict', { block: 'another' })]
    const result = match(snapshot(formerly.map((id) => resource(id))), bindings, { model: diagrams([ledger, retyped, standIn]) })
    expect(result.bindingProblems).toEqual([
      { kind: 'conflictingBindings', resourceId: 'conflict', blocks: ['another', 'ledger'] },
      { kind: 'missingBlock', resourceId: 'missing', blocks: ['gone'] },
      { kind: 'wrongBlockType', resourceId: 'retyped', blocks: ['retyped'] },
      { kind: 'excludedBlock', resourceId: 'stand', blocks: ['stand'] },
    ])
    expect(result.proposed).toEqual([])
    expect(result.matched).toEqual([])
  })

  it('excludes people, clients, external systems, groups, notes and stand-ins from inventory coverage', () => {
    const excluded = ['user', 'client', 'externalSystem', 'group', 'note']
    const drawing = diagrams([...excluded.map((type) => node(type, type)), { ...ledger, standIn: true }])
    const maps = { ...mapping, resources: [...mapping.resources, ...excluded.map((type) => ({ resource: type, block: type }))] }
    const result = match(snapshot([], { complete: true }), [], { model: drawing, mapping: maps })
    expect(result.absent).toEqual([])
    expect(result.mappingProblems.map(({ kind }) => kind)).toEqual(excluded.map(() => 'excludedBlockType'))
  })

  it('is repeatable and independent of input order, and distinguishes older and aged observations', () => {
    const inventory = snapshot([resource(ID), resource('extra'), resource('other', 'none')], { revision: 'r1', complete: true })
    const bindings = [binding(), binding('no-longer')]
    const nodes = [ledger, { ...ledger, id: 'second', name: 'Unseen' }]
    const result = match(inventory, bindings, { model: diagrams(nodes) })
    expect(match(inventory, bindings, { model: diagrams(nodes) })).toEqual(result)
    expect(match({ ...inventory, resources: inventory.resources.toReversed() }, bindings.toReversed(), {
      model: diagrams(nodes.toReversed()), mapping: { ...mapping, resources: [{ ...mapping.resources[0]!, fields: mapping.resources[0]!.fields!.toReversed() }] },
    })).toEqual(result)
    expect(result.freshness.status).toBe('current')
    expect(match({ ...inventory, observedAt: '2026-12-24T13:30:00+05:30' }, bindings).freshness.status).toBe('current')
    expect(match({ ...inventory, observedAt: '2026-12-23T08:00:00Z', revision: 'new-looking-revision' }, bindings).freshness).toEqual({ status: 'olderThanConfirmed', confirmedObservedAt: OBSERVED, maxAgeDays: 30 })
    expect(match(inventory, bindings, { now: Date.parse('2027-01-24T08:00:00Z') }).freshness.status).toBe('old')
    expect(match(inventory, bindings, { now: Date.parse('2027-01-23T08:00:00Z') }).freshness.status).toBe('current')
  })

  it('names a sensitive attribute the mapping does not use, without its value', () => {
    const secret = { ...resource(ID), attributes: { apiToken: 'secret-example' }, sensitive: ['apiToken'] }
    const result = match(snapshot([secret]))
    expect(result.mappingProblems).toEqual([{ kind: 'sensitiveAttribute', resourceId: ID, attribute: 'apiToken' }])
    expect(JSON.stringify(result)).not.toContain('secret-example')
    expect(resourceMatchLines(result, snapshot([secret])).join('\n')).toContain('marks attribute "apiToken" as sensitive')
  })

  it('exposes only mapped, usable values and reports sensitive keys even without a candidate', () => {
    const secret = { ...resource(ID), attributes: { class: 'secret-example', copies: 'wrong-kind-example', internal: { note: 'unlisted-example' } }, sensitive: ['class'] }
    const current = snapshot([secret])
    const result = match(current)
    expect(result.mappingProblems).toEqual([
      { kind: 'sensitiveAttribute', resourceId: ID, attribute: 'class', property: 'tier' },
      { kind: 'invalidAttribute', resourceId: ID, attribute: 'copies', property: 'replicas' },
    ])
    expect(result.proposed[0]?.properties).toEqual([])
    expect(match(current, [], { model: diagrams([]) }).mappingProblems).toEqual(result.mappingProblems)
    expect(JSON.stringify([result, resourceMatchLines(result, current)])).not.toMatch(/secret-example|wrong-kind-example|unlisted-example/)
  })

  it('reports unknown provider block types, property keys and unusable translations', () => {
    const result = match(snapshot([]), [], { mapping: { ...mapping, resources: [
      { resource: 'unavailable', block: 'anotherProviderBlock' },
      { resource: 'known', block: 'ledgerStore', fields: [{ from: 'a', to: 'unknown' }, { from: 'b', to: 'replicas', values: { single: 'one' } }] },
    ] } })
    expect(result.mappingProblems.map(({ kind }) => kind)).toEqual(['invalidTranslation', 'unknownProperty', 'unknownBlockType'])
    expect(result.unknown).toEqual([{ block: ledgerRef() }])
  })
})

function ledgerRef() {
  return { id: ledger.id, name: ledger.name, type: ledger.type }
}
