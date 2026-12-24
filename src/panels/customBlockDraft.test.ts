import { describe, expect, it } from 'vitest'
import { icons } from '../canvas/iconSet.ts'
import { parseModel } from '../model/validate.ts'
import { core } from '../packs/core/manifest.ts'
import type { PaletteEntry, PropField } from '../packs/types.ts'
import { model, node } from '../testing/fixtures.ts'
import { BLOCK_COLOURS, EXTENDABLE_KINDS, ICON_CHOICES, freeId, typeIdOf } from './customBlocks.ts'
import {
  draftOf,
  entryOf,
  freshDraft,
  newOption,
  newProp,
  OPTIONS_MAX,
  PROPS_MAX,
  sameDraft,
  withKind,
  NAME_MAX_LENGTH,
} from './customBlockDraft.ts'
import type { BlockDraft, DraftContext, PropDraft } from './customBlockDraft.ts'
import { heldValuesOf } from '../model/customTypeValues.ts'

/** A pack of one type, so a new type can meet an id that is spoken for without meeting its name. */
const finance = { id: 'finance', name: 'Finance', version: '1.0.0', description: '', palette: [{ type: 'ledger', label: 'Finance ledger', colour: '#0E9F8A', category: 'Money', extends: 'database' }] }

const context = (over: Partial<DraftContext> = {}): DraftContext => ({ defined: [], packs: [core], nodes: [], ...over })

/** What a save writes. Throws what was still wrong, so a test that meant to save reads as broken when it did not. */
function saved(draft: BlockDraft, at: DraftContext = context()): PaletteEntry {
  const result = entryOf(draft, at)
  if (!result.ok) throw new Error(JSON.stringify(result.problems))
  return result.entry
}

/** What is still wrong with a draft, keyed by field: nothing when it can be saved. */
function problemsOf(draft: BlockDraft, at: DraftContext = context()): Record<string, string> {
  const result = entryOf(draft, at)
  return result.ok ? {} : result.problems
}

const specExample: PaletteEntry = {
  type: 'paymentService',
  label: 'Payment service',
  icon: 'keyManagement',
  colour: '#4F6BED',
  category: 'Payments',
  extends: 'service',
  defaults: {},
  props: [
    { key: 'fallsBack', label: 'Falls back to another provider', type: 'boolean' },
    { key: 'settlesIn', label: 'Settles in', type: 'enum', options: [{ value: 'days', label: 'Days' }, { value: 'weeks', label: 'Weeks' }] },
  ],
}
const everyKind: PaletteEntry = {
  type: 'mixed',
  label: 'Mixed bag',
  colour: '#0E9F8A',
  category: 'Data',
  extends: 'database',
  props: [
    { key: 'rate', label: 'Rate', type: 'number', nullable: true },
    { key: 'strict', label: 'Strict', type: 'number' },
    { key: 'audited', label: 'Audited', type: 'boolean' },
    { key: 'owner', label: 'Owner', type: 'text' },
    { key: 'size', label: 'Size', type: 'enum', options: [{ value: 'small', label: 'Small' }, { value: '', label: 'Not said' }] },
  ],
}

const named = (text: string, over: Partial<BlockDraft> = {}): BlockDraft => ({ ...freshDraft(), label: text, ...over })

/** A new property, not written yet. */
const property = (over: Partial<PropDraft> = {}): PropDraft => ({ id: 'p1', key: '', label: 'Property', kind: 'text', nullable: true, options: [], ...over })

/** The spec example with its second property (the choice) changed. */
const choice = (options: PropDraft['options'], over: Partial<PropDraft> = {}): BlockDraft => {
  const draft = draftOf(specExample)
  return { ...draft, props: [draft.props[0]!, { ...draft.props[1]!, options, ...over }] }
}
const typed = (labels: string[]) => labels.map((text, at) => ({ id: `o${at + 1}`, label: text, value: null }))
const KEYS = ['type', 'label', 'icon', 'colour', 'category', 'extends', 'defaults', 'props']
const FIELD_KEYS = ['key', 'label', 'type', 'nullable', 'options']

describe('a block type read into a draft and written back', () => {
  it.each([
    specExample,
    everyKind,
    { type: 'old', label: 'Old one', colour: '#4F6BED', category: 'Compute', extends: 'service' },
  ])('writes $type back exactly as it was saved, so saving without an edit changes nothing', (entry) => {
    const draft = draftOf(entry)

    expect(draft.type).toBe(entry.type)
    expect(problemsOf(draft, context({ defined: [entry] }))).toEqual({})
    expect(JSON.stringify(saved(draft, context({ defined: [entry] })))).toBe(JSON.stringify(entry))
  })

  it('round trips through the file reader, values of drawn blocks included', async () => {
    for (const [entry, props] of [
      [specExample, { fallsBack: true, settlesIn: 'weeks' }],
      [everyKind, { rate: 12, strict: 0, audited: false, owner: 'Ada', size: 'small' }],
    ] as const) {
      const written = JSON.parse(JSON.stringify(saved(draftOf(entry))))
      const opened = await parseModel({ version: 1, nodes: [{ id: 'one', type: entry.type, name: 'One', props }], edges: [], blocks: [written] }, [core])

      expect(opened.ok, opened.ok ? '' : opened.errors.join('; ')).toBe(true)
      if (!opened.ok) return
      expect(opened.model.blocks).toEqual([written])
      expect(opened.warnings).toEqual([])
      expect(opened.model.nodes[0]?.props).toEqual(props)
    }
  })

  it('writes only the keys the file\u2019s schema knows, and never an undefined one', () => {
    expect(saved(named('Bare'))).toEqual({ type: 'bare', label: 'Bare', colour: '#4F6BED', category: 'Compute', extends: 'service' })
    const full = saved(named('Full', { icon: 'database', category: 'Money', defaults: { note: 'Ada' }, props: [{ ...property(), key: 'note' }] }))
    expect(Object.keys(full)).toEqual(KEYS)
    for (const field of full.props ?? []) expect(Object.keys(field).every((key) => FIELD_KEYS.includes(key))).toBe(true)
    expect(JSON.stringify(full)).not.toContain('undefined')
    // An icon left out is the icon of the kind it extends.
    expect('icon' in saved(named('No icon'))).toBe(false)
  })

  it('falls back, for a category left empty, to the category of the kind it extends', () => {
    expect(saved(named('Nightly job')).category).toBe('Compute')
    expect(saved(named('Nightly job', { extends: 'database' })).category).toBe('Data')
    expect(saved(named('Nightly job', { category: '  Back office ' })).category).toBe('Back office')
    // A kind a pack defines keeps that pack's category; one nothing defines gets a category of its own.
    expect(saved(named('Till', { extends: 'ledger' }), context({ packs: [core, finance] })).category).toBe('Money')
    expect(saved(named('Till', { extends: 'nowhere' }), context({ packs: [core, finance] })).category).toBe('Custom blocks')
  })

  it('keeps what a fresh block starts with only where a property still holds that value', () => {
    const draft = { ...draftOf(specExample), defaults: { ...specExample.defaults, fallsBack: true, settlesIn: 'weeks', gone: 1, fallsBackInWords: 'yes' } }
    // `gone` and `fallsBackInWords` were properties of this type before the change.
    const before = { ...specExample, props: [...(specExample.props ?? []), { key: 'gone', label: 'Gone', type: 'number' as const }, { key: 'fallsBackInWords', label: 'In words', type: 'text' as const }] }
    expect(saved(draft, context({ defined: [before] })).defaults).toEqual({ fallsBack: true, settlesIn: 'weeks' })
    // A value of the wrong kind is not a start for anything.
    expect(saved({ ...draftOf(specExample), defaults: { fallsBack: 'yes' } }).defaults).toEqual({})
    // A choice that stops offering a value cannot start blocks with it.
    const narrowed = { ...choice(typed(['Days', 'Months'])), defaults: { settlesIn: 'weeks' } }
    expect(saved(narrowed).defaults).toEqual({})
    expect(saved({ ...narrowed, defaults: { settlesIn: 'days' } }).defaults).toEqual({ settlesIn: 'days' })
    // A type that says nothing of what its blocks start with goes on saying nothing.
    expect(saved(named('Bare')).defaults).toBeUndefined()
  })
})

describe('the name and the id', () => {
  it('gives a new type an id made from its name, and one that is taken gets a number', () => {
    expect(saved(named('  Payment service '))).toMatchObject({ type: 'paymentService', label: 'Payment service' })
    const drawn = context({ nodes: [node('a', 'paymentService')] })
    expect(saved(named('Payment service'), drawn).type).toBe('paymentService2')
    expect(saved(named('Payment service'), { ...drawn, defined: [{ ...specExample, type: 'paymentService2', label: 'Other' }] }).type).toBe('paymentService3')
    // A type of an active pack.
    expect(saved(named('Ledger'), context({ packs: [core, finance] })).type).toBe('ledger2')
  })

  it('tells apart names in a script with no letters for an id, which all read as custom', () => {
    expect(typeIdOf('भुगतान लेजर')).toBe('custom')
    const first = saved(named('भुगतान लेजर'))
    const second = saved(named('रजिस्टर'), context({ defined: [first] }))

    expect([first.type, second.type]).toEqual(['custom', 'custom2'])
    expect([first.label, second.label]).toEqual(['भुगतान लेजर', 'रजिस्टर'])
  })

  it('never changes the id of a type that is saved, whatever its name becomes', () => {
    const renamed = saved({ ...draftOf(specExample), label: 'Checkout' }, context({ defined: [specExample], nodes: [node('a', 'checkout')] }))

    expect(renamed.type).toBe('paymentService')
    expect(renamed.label).toBe('Checkout')
  })

  it('refuses a name that is missing, too long, or the name of another type', () => {
    const tooLong = `Use ${NAME_MAX_LENGTH} characters or fewer for the name.`
    expect(problemsOf(named(''))).toEqual({ label: 'Give the block type a name.' })
    expect(problemsOf(named('   '))).toEqual({ label: 'Give the block type a name.' })
    expect(saved(named('a'.repeat(NAME_MAX_LENGTH))).label).toHaveLength(NAME_MAX_LENGTH)
    expect(problemsOf(named('a'.repeat(NAME_MAX_LENGTH + 1)))).toEqual({ label: tooLong })
    // Another case and spacing of the name of a type the drawing defines.
    expect(problemsOf(named(' payment   SERVICE '), context({ defined: [specExample] }))).toEqual({ label: '"Payment service" is already the name of another block type. Choose a different name.' })
    // The name of a type of an active pack.
    expect(problemsOf(named('DATABASE'))).toEqual({ label: '"Database" is already the name of another block type. Choose a different name.' })
    // The type's own name is not another's.
    expect(problemsOf(draftOf(specExample), context({ defined: [specExample] }))).toEqual({})
  })

  it('does not take the name of the type being changed for the name of another, where the active packs list it too', () => {
    // The store makes a pack of the drawing's own types, so a saved type is listed twice: among the defined, and in that pack.
    const own = { id: 'custom', name: 'Custom blocks', version: '1.0.0', description: '', palette: [specExample], rules: [] }
    const both = context({ defined: [specExample], packs: [core, own] })

    expect(problemsOf(draftOf(specExample), both)).toEqual({})
    expect(Object.keys(problemsOf({ ...draftOf(specExample), label: 'Database' }, both))).toEqual(['label'])
    // A new type still meets the saved one by name.
    expect(problemsOf(named('Payment service'), both).label).toContain('already the name of another block type')
  })

  it('lets a type a team had already named General be changed under its own name', () => {
    const teams: PaletteEntry = { type: 'general', label: 'General', extends: 'service', colour: '#4F6BED', category: 'Custom blocks' }
    const at = context({ defined: [teams] })
    expect(saved({ ...draftOf(teams), colour: '#D2557B' }, at)).toEqual({ ...teams, colour: '#D2557B' })
  })

  it('refuses more properties than the file would keep', () => {
    const crowd = (size: number) => named('Crowded', { props: Array.from({ length: size }, (_, at) => property({ id: `p${at + 1}`, label: `Property ${at + 1}` })) })
    expect(PROPS_MAX).toBe(8)
    expect(saved(crowd(PROPS_MAX)).props).toHaveLength(PROPS_MAX)
    expect(problemsOf(crowd(PROPS_MAX + 1))).toEqual({ 'prop-add': `A block type has ${PROPS_MAX} properties at most.` })
  })

  it('lists its problems in the order the form shows the fields', () => {
    const draft = named('a'.repeat(NAME_MAX_LENGTH + 1), { props: [property({ label: '' }), property({ id: 'p2', label: 'Speed', kind: 'enum', options: typed(['']) })] })

    expect(Object.keys(problemsOf(draft))).toEqual(['label', 'prop-p1-label', 'prop-p2-option-o1', 'prop-p2-option-add'])
    expect(problemsOf({ ...named('Odd'), colour: '' })).toEqual({ colour: 'Choose a colour.' })
    expect(problemsOf({ ...named('Odd'), extends: '' })).toEqual({ extends: 'Choose what this block is a kind of.' })
  })
})

describe('the properties', () => {
  const written = (draft: BlockDraft): readonly PropField[] => saved(draft).props ?? []

  it('keeps the key of a saved property when its label changes', () => {
    const draft = draftOf(specExample)
    expect(written({ ...draft, props: [{ ...draft.props[0]!, label: 'Falls over' }] })).toEqual([{ key: 'fallsBack', label: 'Falls over', type: 'boolean' }])
  })

  it('makes the key of a new property from its label, numbered where that key is taken', () => {
    // By a field of the kind it extends: the kind's own, and one a pack adds to it.
    const kindFields = named('Worker', { props: [property({ label: 'Instances', kind: 'number' }), property({ id: 'p2', label: 'Requests per second', kind: 'number' })] })
    expect(written(kindFields).map((field) => field.key)).toEqual(['instances2', 'requestsPerSecond2'])
    // By another new property of the same type.
    const twice = named('Worker', { props: [property({ label: 'Rate', kind: 'number' }), property({ id: 'p2', label: 'Rate!', kind: 'number' })] })
    expect(written(twice).map((field) => field.key)).toEqual(['rate', 'rate2'])
    // By a saved property that stands after it.
    const after = named('Worker', { extends: 'note', props: [property({ label: 'Instances', kind: 'number' }), property({ id: 'p2', key: 'instances', label: 'Kept', kind: 'number' })] })
    expect(written(after).map((field) => field.key)).toEqual(['instances2', 'instances'])
  })

  it('writes each kind with what it needs, and nothing more', () => {
    const draft = named('Kinds', { props: [
      property({ label: 'Rate', kind: 'number', nullable: true }),
      property({ id: 'p2', label: 'Strict', kind: 'number', nullable: false }),
      property({ id: 'p3', label: 'Audited', kind: 'boolean', options: typed(['Ignored']) }),
      property({ id: 'p4', label: 'Owner', kind: 'text' }),
    ] })
    expect(written(draft)).toEqual([
      { key: 'rate', label: 'Rate', type: 'number', nullable: true },
      { key: 'strict', label: 'Strict', type: 'number' },
      { key: 'audited', label: 'Audited', type: 'boolean' },
      { key: 'owner', label: 'Owner', type: 'text' },
    ])
  })

  it('refuses a property with no label, or with the label of an earlier property of the type', () => {
    const blank = named('Ledger', { props: [property({ id: 'p7', label: '  ' })] })
    expect(problemsOf(blank)).toEqual({ 'prop-p7-label': 'Give the property a label.' })
    // The later of the two is the one asked to change.
    const [first, second] = draftOf(specExample).props
    expect(problemsOf({ ...draftOf(specExample), props: [first!, { ...second!, label: ' FALLS back to another   provider ' }] })).toEqual({ 'prop-p2-label': 'Another property of this block type is already called "Falls back to another provider".' })
    expect(written(named('Ledger', { props: [property({ label: ' elsewhere ' })] }))[0]?.label).toBe('elsewhere')
  })

  it('starts a property as a choice with the two options it needs, and keeps them across a change of kind', () => {
    const first = { ...newProp(named('Ledger')), label: 'Speed' }
    expect(first).toMatchObject({ id: 'p1', key: '', kind: 'boolean' })

    const asChoice = withKind(first, 'enum')
    expect(asChoice.options.map((one) => one.id)).toEqual(['o1', 'o2'])
    expect(problemsOf(named('Ledger', { props: [asChoice] }))).toEqual({ 'prop-p1-option-o1': 'Give the option a label.', 'prop-p1-option-o2': 'Give the option a label.' })
    expect(withKind(withKind(asChoice, 'text'), 'enum').options).toHaveLength(2)
    // A choice that has options already is left alone.
    expect(withKind(asChoice, 'enum')).toBe(asChoice)
  })

  it('gives a new property and a new option an id that none of the draft has', () => {
    const draft = draftOf(specExample)
    const three = { ...draft, props: [...draft.props, newProp(draft)] }
    expect(three.props[2]?.id).toBe('p3')
    const removed = { ...three, props: three.props.filter((one) => one.id !== 'p2') }
    expect(newProp(removed).id).toBe('p2')
    expect(newOption(draft.props[1]!).id).toBe('o3')
    expect(newOption({ ...draft.props[1]!, options: [] }).id).toBe('o1')
  })
})

describe('the options of a choice', () => {
  it('keeps the value of a saved option when its label changes', () => {
    const field = saved(choice([{ id: 'o1', label: 'Business days', value: 'days' }, { id: 'o2', label: 'Weeks', value: 'weeks' }])).props?.[1]

    expect(field).toEqual({ key: 'settlesIn', label: 'Settles in', type: 'enum', options: [{ value: 'days', label: 'Business days' }, { value: 'weeks', label: 'Weeks' }] })
  })

  it('reads a saved option whose value is empty as saved', () => {
    expect(draftOf(everyKind).props[4]?.options[1]).toEqual({ id: 'o2', label: 'Not said', value: '' })
  })

  it('makes the value of a new option from its label, numbered where that value is taken', () => {
    expect(saved(choice(typed(['Many tenants', 'Many Tenants!', 'Days']))).props?.[1]).toEqual({
      key: 'settlesIn', label: 'Settles in', type: 'enum',
      options: [{ value: 'manyTenants', label: 'Many tenants' }, { value: 'manyTenants2', label: 'Many Tenants!' }, { value: 'days', label: 'Days' }],
    })
    // A saved value comes first, whatever the order.
    const field = saved(choice([{ id: 'o1', label: 'Kept', value: null }, { id: 'o2', label: 'Old', value: 'kept' }])).props?.[1]
    expect(field?.type === 'enum' && field.options).toEqual([{ value: 'kept2', label: 'Kept' }, { value: 'kept', label: 'Old' }])
  })

  it('needs two options at least and eight at most, each with a label of its own', () => {
    const least = 'A choice needs at least two options.'
    expect(OPTIONS_MAX).toBe(8)
    expect(problemsOf(choice([]))).toEqual({ 'prop-p2-option-add': least })
    expect(problemsOf(choice(typed(['Days'])))).toEqual({ 'prop-p2-option-add': least })
    const eight = typed(Array.from({ length: OPTIONS_MAX }, (_, at) => `Option ${at + 1}`))
    expect(problemsOf(choice(eight))).toEqual({})
    expect(problemsOf(choice([...eight, { id: 'o9', label: 'One more', value: null }]))).toEqual({ 'prop-p2-option-add': `A choice has ${OPTIONS_MAX} options at most.` })
    // An option with no label, or the label of an earlier one, is said at that option, before the count.
    expect(problemsOf(choice(typed(['Days', '  '])))).toEqual({ 'prop-p2-option-o2': 'Give the option a label.' })
    expect(problemsOf(choice(typed(['Days', ' weeks ', 'WEEKS'])))).toEqual({ 'prop-p2-option-o3': 'Another option is already called "weeks".' })
    expect(problemsOf(choice(typed([''])))).toEqual({ 'prop-p2-option-o1': 'Give the option a label.', 'prop-p2-option-add': least })
  })
})

describe('what the blocks drawn of a type hold', () => {
  const drawnPacks = [core, { ...finance, id: 'custom', palette: [specExample] }]
  const drawn = model([node('a', 'paymentService', { fallsBack: true, settlesIn: 'weeks' }), node('b', 'paymentService', { settlesIn: 'days' }), node('c', 'service', { fallsBack: true })])
  const listed = (held: ReturnType<typeof heldValuesOf>) => ({ keys: [...held.keys], options: [...held.options].map(([key, values]) => [key, [...values]]) })

  it('is the keys with a value, and for a choice the values chosen, of the blocks of that type alone', () => {
    expect(listed(heldValuesOf(drawn, drawnPacks, specExample))).toEqual({ keys: ['fallsBack', 'settlesIn'], options: [['settlesIn', ['weeks', 'days']]] })
  })

  it('is nothing when no block of the type is drawn, even where the type has defaults', () => {
    expect(listed(heldValuesOf(model([node('c', 'service')]), drawnPacks, { ...specExample, defaults: { fallsBack: true } }))).toEqual({ keys: [], options: [] })
    expect(listed(heldValuesOf(drawn, drawnPacks, undefined))).toEqual({ keys: [], options: [] })
  })

  it('counts what the type gives every block, where a block is drawn', () => {
    expect(listed(heldValuesOf(model([node('a', 'paymentService')]), drawnPacks, { ...specExample, defaults: { fallsBack: true, settlesIn: null } }))).toEqual({ keys: ['fallsBack'], options: [] })
  })
})

describe('whether a draft was changed', () => {
  it('is read by what it holds, not by where it was typed', () => {
    const opened = draftOf(specExample)
    expect(sameDraft({ ...opened, props: opened.props.map((one) => ({ ...one })) }, opened)).toBe(true)
    expect(sameDraft({ ...opened, label: 'Other' }, opened)).toBe(false)
    expect(sameDraft(freshDraft(), freshDraft())).toBe(true)
  })
})

describe('what the sheet offers', () => {
  it('offers the colours the core blocks are drawn in, each with a name of its own', () => {
    expect(BLOCK_COLOURS.map((one) => one.value)).toEqual([...new Set(core.palette.map((one) => one.colour))])
    expect(new Set(BLOCK_COLOURS.map((one) => one.label)).size).toBe(BLOCK_COLOURS.length)
  })

  it('shows one tile for each picture the canvas can draw, named for what it shows', () => {
    const picture = (key: string) => icons[key]
    // Every icon has its picture among the tiles, and no picture is there twice.
    expect(Object.values(icons).every((icon) => ICON_CHOICES.some((one) => picture(one.key) === icon))).toBe(true)
    expect(new Set(ICON_CHOICES.map((one) => picture(one.key))).size).toBe(ICON_CHOICES.length)
    // The first key a picture is known by stands for it: the globe is the CDN's, not the external system's.
    expect(ICON_CHOICES.filter((one) => picture(one.key) === picture('externalSystem')).map((one) => one.key)).toEqual(['cdn'])
    for (const { key, label } of ICON_CHOICES) {
      expect(label).not.toBe(key)
      expect(label).not.toMatch(/^[a-z]/)
      expect(picture(key)).toBeDefined()
    }
  })

  it('offers the original core kinds and General, each with the core category and colour', () => {
    expect(EXTENDABLE_KINDS.map((one) => one.type)).toEqual(['service', 'job', 'database', 'fileStore', 'cache', 'queue', 'loadBalancer', 'user', 'client', 'externalSystem', 'core.general'])
    for (const kind of EXTENDABLE_KINDS) {
      const entry = core.palette.find((one) => one.type === kind.type)
      expect(entry?.label).toBe(kind.label)
      expect(entry?.category).toBe(kind.category)
      expect(entry?.colour).toBe(kind.colour)
    }
  })

  it('gives an id that is free the number after the ones taken', () => {
    expect(freeId('custom', new Set())).toBe('custom')
    expect(freeId('custom', new Set(['custom']))).toBe('custom2')
    expect(freeId('custom', new Set(['custom', 'custom2']))).toBe('custom3')
  })
})
