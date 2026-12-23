import { describe, expect, it } from 'vitest'
import { manifest as aws } from '../packs/aws/manifest.ts'
import { core } from '../packs/core/manifest.ts'
import type { PaletteEntry } from '../packs/types.ts'
import { model as diagram } from '../testing/fixtures.ts'
import type { BlockLibrary } from './blockLibrary.ts'
import { applyBlockLibrary, blockLibraryPlanLines, planBlockLibrary } from './blockLibraryPlan.ts'
import { defineBlockType, removeBlockType } from './ops.ts'
import { contentChecksum } from './stableText.ts'
import type { Model } from './types.ts'
import { parseModel } from './validate.ts'

const type = (id: string, patch: Partial<PaletteEntry> = {}): PaletteEntry => ({ type: id, label: id, colour: '#4F6BED', category: 'Acme', extends: 'service', ...patch })
const library = (version: string, ...blocks: PaletteEntry[]): BlockLibrary => ({ schemaVersion: 1, id: 'acme', name: 'Acme', version, blocks })
const add = (model: Model, from: BlockLibrary) => applyBlockLibrary(model, planBlockLibrary(model, from, [core]))
const lines = (model: Model, from: BlockLibrary) => blockLibraryPlanLines(planBlockLibrary(model, from, [core]))

const empty = diagram([])
const first = library('1.0.0', type('payments', { defaults: { instances: 2 } }), type('ledger'))
const second = library('2.0.0', type('payments', { label: 'Payments', extends: 'job', defaults: { instances: 3 }, props: [{ key: 'tier', label: 'Tier', type: 'text' }] }), type('risk'))
const inUse: Model = { ...add(empty, first), nodes: [{ id: 'p1', type: 'payments', name: 'Pay', props: { instances: 2 } }] }

describe('adding a block library', () => {
  it('adds every type and records its library and version', () => {
    const next = add(empty, first)
    expect(next.blocks).toEqual(first.blocks)
    expect(next.blockSources).toMatchObject({ payments: { library: 'acme', name: 'Acme', version: '1.0.0' }, ledger: { library: 'acme', name: 'Acme', version: '1.0.0' } })
  })

  it('names a block whose value an update does not take', () => {
    const withTier = (...values: string[]) => type('payments', { props: [{ key: 'tier', label: 'Tier', type: 'enum', options: values.map((value) => ({ value, label: value })) }] })
    const drawn: Model = { ...add(empty, library('1.0.0', withTier('gold', 'tin'))), nodes: [{ id: 'p1', type: 'payments', name: 'Pay', props: { tier: 'gold' } }] }
    const said = 'the block "Pay" has a value for "Tier" that this version does not take'
    expect(lines(drawn, library('2.0.0', withTier('silver', 'tin'))).join(' ')).toContain(said)
    expect(lines(drawn, library('2.0.0', withTier('gold', 'silver'))).join(' ')).not.toContain(said)
  })

  it('names a type of the diagram that starts with a value an update does not take, unless the update changes that type too', () => {
    const withTier = (value: string) => type('payments', { props: [{ key: 'tier', label: 'Tier', type: 'enum', options: [value, 'tin'].map((one) => ({ value: one, label: one })) }] })
    const starting = (tier: string) => type('refunds', { label: 'Refunds', extends: 'payments', defaults: { tier } })
    const said = 'the block type "Refunds" has a value for "Tier" that this version does not take'
    const update = (model: Model, from: BlockLibrary) => blockLibraryPlanLines(planBlockLibrary(model, from, [core, { ...core, id: 'custom', palette: [...model.blocks!], rules: [] }])).join(' ')

    const own = defineBlockType(add(empty, library('1.0.0', withTier('gold'))), starting('gold')).model
    expect(update(own, library('2.0.0', withTier('silver')))).toContain(said)
    const both = add(empty, library('1.0.0', withTier('gold'), starting('gold')))
    expect(update(both, library('2.0.0', withTier('silver'), starting('silver')))).not.toContain(said)
  })

  it('changes nothing the second time, whatever the order of the keys', () => {
    const model = { ...inUse, blocks: inUse.blocks!.map((entry) => Object.fromEntries(Object.entries(entry).toReversed()) as PaletteEntry) }
    expect(add(model, first)).toBe(model)
    expect(lines(model, first).at(-1)).toBe('The diagram already has all of this version.')
  })

  it('previews an update with the changed fields, the blocks affected and the types that stay', () => {
    expect(lines(inUse, second)).toEqual([
      'This diagram has types from version 1.0.0. The library is version 2.0.0.',
      'Changed: Payments (used by 1 block). name: payments → Payments; kind: service → job; default of instances: 2 → 3; property added: Tier',
      'New: risk',
      'Not in this version, and kept: ledger',
      'Blocks already drawn keep the values they have.',
    ])
  })

  it('updates the types, keeps drawn blocks as they are, and goes back with the earlier version', () => {
    const updated = add(inUse, second)
    expect(updated.nodes).toBe(inUse.nodes)
    expect(updated.blocks?.map((entry) => entry.label)).toEqual(['Payments', 'ledger', 'risk'])
    expect(updated.blockSources).toMatchObject({ payments: { version: '2.0.0' }, ledger: { version: '1.0.0' } })

    const back = add(updated, first)
    expect(back.blocks?.find((entry) => entry.type === 'payments')).toEqual(first.blocks[0])
    expect(back.blockSources).toMatchObject({ payments: { version: '1.0.0' }, risk: { version: '2.0.0' } })
  })

  it('never replaces a type that was defined in the diagram or came from another library', () => {
    const own: Model = { ...empty, blocks: [type('payments', { colour: '#000000' })] }
    const others: Model = { ...own, blockSources: { payments: { library: 'other', name: 'Other', version: '1', checksum: contentChecksum(own.blocks![0]) } } }

    expect(add(own, first)).toBe(own)
    expect(add(others, first)).toBe(others)
    expect(lines(own, first)[0]).toContain('Conflict: payments. "payments" was defined in this diagram and is different here')
    expect(lines(others, first)[0]).toContain('came from the library "Other"')
  })

  it('keeps a type that an older app removed and defined again, whose source is still recorded', async () => {
    // An app from before sources keeps `blockSources` as it finds it, whatever happens to the types.
    const kept: Model = { ...inUse, blocks: [first.blocks[1]!, type('payments', { colour: '#000000' })] }
    const read = await parseModel(JSON.parse(JSON.stringify(kept)), [core])
    if (!read.ok) throw new Error('the file does not open')

    for (const version of [first, second]) {
      expect(lines(read.model, version)).toContainEqual(expect.stringMatching(/^Conflict: payments \(used by 1 block\)\. "payments" was changed in this diagram after it came from the library "Acme"/i))
      expect(add(read.model, version)).toBe(read.model)
    }
  })

  it('still updates a type nobody changed, after the file is saved and opened', async () => {
    const read = await parseModel(JSON.parse(JSON.stringify(inUse)), [core])
    expect(read.ok && planBlockLibrary(read.model, second, [core])).toMatchObject({ problem: null, changes: [{ type: 'payments', status: 'changed' }, { type: 'risk', status: 'new' }] })
  })

  it.each([0, 1])('replaces neither of two types with one id, whichever is the same as the library’s (%i)', (at) => {
    const own = type('payments', { colour: '#000000' })
    const twice: Model = { ...empty, blocks: at === 0 ? [first.blocks[0]!, own] : [own, first.blocks[0]!] }
    expect(lines(twice, first)[0]).toContain('Conflict: payments. "payments" is defined 2 times in this diagram')
    expect(add(twice, first)).toBe(twice)
  })

  it('treats a type removed and defined again under the same id as the diagram’s own', () => {
    const removed = removeBlockType(inUse, 'payments', 'plain')
    expect(Object.keys(removed.blockSources ?? {})).toEqual(['ledger'])
    const redefined = defineBlockType(removed, type('payments', { colour: '#000000' })).model
    expect(planBlockLibrary(redefined, first, [core]).changes[0]?.status).toBe('conflict')
    expect(add(redefined, first)).toBe(redefined)

    expect(removeBlockType(removed, 'ledger', 'plain')).not.toHaveProperty('blockSources')
  })

  it('records the library for a type the diagram already had with the same content', () => {
    const own: Model = { ...empty, blocks: [...first.blocks] }
    expect(add(own, first).blockSources).toHaveProperty('payments')
  })

  it('refuses a type an active pack has, and more types than a diagram holds', () => {
    const taken = library('1.0.0', type(aws.palette![0]!.type))
    expect(planBlockLibrary(empty, taken, [core, aws]).changes[0]?.status).toBe('conflict')

    const full: Model = { ...empty, blocks: Array.from({ length: 19 }, (_, at) => type(`own${at}`)) }
    expect(planBlockLibrary(full, first, [core]).problem).toContain('This would make 21 custom block types')
    expect(add(full, first)).toBe(full)
  })
})
