import { describe, expect, it } from 'vitest'
import { redefineBlockType, removeBlockType } from '../model/ops.ts'
import type { Model, Props } from '../model/types.ts'
import { parseModel } from '../model/validate.ts'
import { core } from '../packs/core/manifest.ts'
import type { PaletteEntry } from '../packs/types.ts'
import { model, node } from '../testing/fixtures.ts'
import { draftOf, entryOf, newOption, newProp, withKind } from './customBlockDraft.ts'
import type { BlockDraft, DraftContext } from './customBlockDraft.ts'

const ledger: PaletteEntry = {
  type: 'ledger', label: 'Ledger', extends: 'service', colour: '#4F6BED', category: 'Compute',
  props: [
    { key: 'tier', label: 'Tier', type: 'enum', options: [{ value: 'gold', label: 'Gold' }, { value: 'silver', label: 'Silver' }, { value: 'tin', label: 'Tin' }] },
    { key: 'quota', label: 'Quota', type: 'number', nullable: true },
  ],
}
const auditLedger: PaletteEntry = { type: 'auditLedger', label: 'Audit ledger', extends: 'ledger', colour: '#4F6BED', category: 'Compute' }

const drawing = (type: string, props: Props): Model => ({ ...model([{ ...node('a', type), name: 'Main ledger', props }]), blocks: [ledger, auditLedger] })
const contextOf = (drawn: Model): DraftContext => {
  const defined = drawn.blocks ?? []
  return { defined, packs: [core, { ...core, id: 'custom', palette: [...defined], rules: [], edges: undefined }], nodes: drawn.nodes }
}
const save = (drawn: Model, change: (draft: BlockDraft) => BlockDraft) => entryOf(change(draftOf(ledger)), contextOf(drawn))
const opensAgain = async (drawn: Model) => (await parseModel(JSON.parse(JSON.stringify(drawn)), [core])).ok

describe('a change to a type that blocks are drawn with', () => {
  it('gives a property a key of its own when the canvas still has a value under the old one', async () => {
    const drawn = drawing('ledger', { tier: 'gold' })
    const result = save(drawn, (draft) => {
      const kept = { ...draft, props: draft.props.filter((prop) => prop.key !== 'tier') }
      return { ...kept, props: [...kept.props, { ...newProp(kept), label: 'Tier', kind: 'number' }] }
    })
    if (!result.ok) throw new Error(JSON.stringify(result.problems))
    expect(result.entry.props?.map((prop) => prop.key)).toEqual(['quota', 'tier2'])
    expect(await opensAgain(redefineBlockType(drawn, result.entry))).toBe(true)
  })

  it.each([
    ['the type itself', 'ledger'],
    ['a type that extends it', 'auditLedger'],
  ])('is refused at the property when a block of %s holds a value it would not take', (_name, type) => {
    const removed = save(drawing(type, { tier: 'gold' }), (draft) => ({ ...draft, props: draft.props.map((prop) => ({ ...prop, options: prop.options.filter((one) => one.value !== 'gold') })) }))
    expect(removed).toEqual({ ok: false, problems: { 'prop-p1-kind': expect.stringContaining('"Main ledger"') } })
    const emptied = save(drawing(type, { quota: null }), (draft) => ({ ...draft, props: draft.props.map((prop) => ({ ...prop, nullable: false })) }))
    expect(emptied).toEqual({ ok: false, problems: { 'prop-p2-kind': expect.stringContaining('"Quota"') } })
  })

  it('is refused when a type that extends it starts with a value it would not take', () => {
    const starting = (tier: string): Model => ({ ...model([node('b', 'auditLedger')]), blocks: [ledger, { ...auditLedger, defaults: { tier } }] })
    const withoutGold = (draft: BlockDraft): BlockDraft => ({ ...draft, props: draft.props.map((prop) => ({ ...prop, options: prop.options.filter((one) => one.value !== 'gold') })) })

    expect(save(starting('gold'), withoutGold)).toEqual({ ok: false, problems: { 'prop-p1-kind': expect.stringContaining('"Audit ledger" extends this one') } })
    expect(save(starting('silver'), withoutGold)).toMatchObject({ ok: true })
    // A value the type refused before the change does not stop it.
    expect(save(starting('unknown'), withoutGold)).toMatchObject({ ok: true })
  })

  it('is refused at the kind it extends when a field of that kind would not take a value', async () => {
    const drawn = drawing('ledger', { stateful: 'yes' })
    // Values of a custom type are not checked when a file opens. Those of the plain block it can later become are.
    const asDatabase = { ...drawn, blocks: [{ ...ledger, extends: 'database' }] }
    expect(await opensAgain(asDatabase)).toBe(true)
    expect(await opensAgain(removeBlockType(asDatabase, 'ledger', 'plain'))).toBe(false)
    expect(save(drawn, (draft) => ({ ...draft, extends: 'database' }))).toEqual({ ok: false, problems: { extends: expect.stringContaining('"Main ledger"') } })
  })

  it('saves when every value still fits', async () => {
    const drawn = drawing('auditLedger', { tier: 'gold', quota: 3, note: 'kept' })
    const result = save(drawn, (draft) => ({ ...draft, props: draft.props.map((prop) => (prop.key === 'tier' ? { ...prop, options: [...prop.options.filter((one) => one.value !== 'tin'), { ...newOption(prop), label: 'Bronze' }] } : withKind(prop, 'number'))) }))
    if (!result.ok) throw new Error(JSON.stringify(result.problems))
    expect(await opensAgain(redefineBlockType(drawn, result.entry))).toBe(true)
  })

  it('is refused at the kind when that kind has a field under the key of a property', () => {
    const replicas = { key: 'replicas', label: 'Replicas', type: 'text' } as const
    const refused = { ok: false, problems: { extends: expect.stringContaining('"Replicas"') } }
    const own = { ...ledger, props: [replicas] }
    // Refused with nothing drawn too: a value written later would be read by the other field.
    for (const props of [{}, { replicas: 'east' }] as Props[]) {
      const drawn = { ...drawing('ledger', props), blocks: [own] }
      expect(entryOf({ ...draftOf(own), extends: 'database' }, contextOf(drawn))).toEqual(refused)
      expect(entryOf({ ...draftOf(own), label: 'Renamed' }, contextOf(drawn)).ok).toBe(true)
    }
    const inherited = { ...drawing('auditLedger', {}), blocks: [ledger, { ...auditLedger, props: [replicas] }] }
    expect(entryOf({ ...draftOf(ledger), extends: 'database' }, contextOf(inherited))).toEqual(refused)
  })

  it('gives a new property a key that no type defined from this one uses', () => {
    const drawn = { ...drawing('ledger', {}), blocks: [ledger, { ...auditLedger, props: [{ key: 'region', label: 'Region', type: 'text' as const }] }] }
    const result = entryOf({ ...draftOf(ledger), props: [{ ...newProp(draftOf(ledger)), label: 'Region' }] }, contextOf(drawn))
    expect(result.ok && result.entry.props?.map((prop) => prop.key)).toEqual(['region2'])
  })

  it('keeps the defaults of the kind it extends, and drops those the new kind has no field for', () => {
    const drawn = drawing('ledger', {})
    const tuned = { ...ledger, defaults: { instances: 3, quota: 5, fromAnotherPack: true } }
    const context = contextOf({ ...drawn, blocks: [tuned] })
    const defaultsAfter = (over: Partial<BlockDraft>) => {
      const result = entryOf({ ...draftOf(tuned), ...over }, context)
      return result.ok && result.entry.defaults
    }
    expect(defaultsAfter({ label: 'Renamed' })).toEqual(tuned.defaults)
    expect(defaultsAfter({ extends: 'queue' })).toEqual({ quota: 5, fromAnotherPack: true })
    expect(defaultsAfter({ props: [] })).toEqual({ instances: 3, fromAnotherPack: true })
  })

  it('opens a choice that came from a file without its options, and asks for them', () => {
    const broken = { ...ledger, props: [{ key: 'tier', label: 'Tier', type: 'enum' }] } as unknown as PaletteEntry
    const draft = draftOf(broken)
    expect(draft.props[0]?.options).toEqual([])
    expect(entryOf(draft, contextOf({ ...drawing('ledger', {}), blocks: [broken] }))).toEqual({ ok: false, problems: { 'prop-p1-option-add': 'A choice needs at least two options.' } })
  })
})
