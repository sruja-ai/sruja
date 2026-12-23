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
})
