import { fieldAccepts } from '../model/changeBlockType.ts'
import type { JsonValue, ModelNode, Props } from '../model/types.ts'
import { fieldsOfNode } from '../packs/properties.ts'
import { isKindOf, paletteEntry } from '../packs/resolve.ts'
import type { Option, PaletteEntry, PropField } from '../packs/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { EXTENDABLE_KINDS, freeId, typeIdOf } from './customBlocks.ts'
import { drawnOf, findMisfit } from '../model/customTypeValues.ts'

/*
 * What the sheet holds while a block type is written (spec 10): a draft, made from a type that is saved or left new,
 * and read back into an entry for the file when it is saved. Pure functions: nothing here is drawn.
 */

/** The most characters a name can have. The file's schema refuses a longer one, and the file would not open. */
export const NAME_MAX_LENGTH = 40
/** How many properties a block type can have, and how many options a choice can have. The file's schema refuses more. */
export const PROPS_MAX = 8
export const OPTIONS_MAX = 8
/** Where a type sits in the blocks panel when it is a kind that nothing active defines. */
const OWN_CATEGORY = 'Custom blocks'

/** The kinds of value a property can hold: the four the file knows for a block type. */
export type PropKind = 'number' | 'boolean' | 'enum' | 'text'

/** The kinds of value, as the form names them. */
export const PROP_KINDS: readonly { value: PropKind; label: string }[] = [
  { value: 'number', label: 'A number' },
  { value: 'boolean', label: 'Yes or no' },
  { value: 'enum', label: 'A choice' },
  { value: 'text', label: 'Text' },
]

/** One option of a property that is a choice, as the form holds it. */
export type OptionDraft = {
  /** Tells the options of one property apart while they are written. */
  id: string
  label: string
  /** What the file stores for this option. Null until the option is first saved, and kept from then on whatever its label becomes. */
  value: string | null
}

/** One property of a block type, as the form holds it. */
export type PropDraft = {
  /** Tells the properties of one type apart while they are written. */
  id: string
  label: string
  kind: PropKind
  /** The key in the file. Empty until the property is first saved, and kept from then on whatever its label becomes. */
  key: string
  /** A number may be left empty. Read for a number only. */
  nullable: boolean
  options: OptionDraft[]
}

/** A block type, as the form holds it while it is written. */
export type BlockDraft = {
  /** The id in the file. Empty for a type not saved yet: one that is saved keeps its id whatever its name becomes. */
  type: string
  label: string
  /** The key of an icon the canvas draws. Empty for the icon of the kind it extends. */
  icon: string
  shape?: JsonValue
  colour: string
  /** Empty for the category of the kind it extends. */
  category: string
  extends: string
  /** What a fresh block of the type starts with. The form does not edit this. Undefined where the file says nothing of it. */
  defaults: Props | undefined
  props: PropDraft[]
}

/** What a draft is checked against when it is saved. */
export type DraftContext = {
  /** The block types the drawing defines, as they stand now. */
  defined: readonly PaletteEntry[]
  /** The packs the drawing runs with. */
  packs: readonly PackManifest[]
  /** The blocks on the canvas. */
  nodes: readonly ModelNode[]
}

/** The entry for the file, or what is still wrong with the draft. Each problem is keyed by the id of its field in the form. */
export type DraftResult = { ok: true; entry: PaletteEntry } | { ok: false; problems: Record<string, string> }

/** The id of a field of the editor, from the key its problem is given under. */
export function fieldIdOf(key: string): string {
  return `custom-block-${key}`
}

/** A kind the editor offers to extend: a core kind, or the kind a saved type already extends. */
export type KindChoice = { type: string; label: string; category: string }

/** The ids of the sheet's own controls that the focus goes to after something is done. */
export const SHEET_IDS = {
  add: 'custom-block-add',
  keepEditing: 'custom-block-keep-editing',
  discard: 'custom-block-discard',
} as const

/** The id of the button in the list that changes a saved type. */
export function changeIdOf(type: string): string {
  return `custom-block-change-${type}`
}

/** The id of the button in the list that removes a saved type. */
export function removeIdOf(type: string): string {
  return `custom-block-remove-${type}`
}

/** The draft a saved type is changed in. What the form does not edit is read as the file has it. */
export function draftOf(entry: PaletteEntry, shape?: JsonValue): BlockDraft {
  return {
    type: entry.type,
    label: entry.label,
    icon: entry.icon ?? '',
    shape,
    colour: entry.colour,
    category: entry.category,
    extends: entry.extends ?? '',
    defaults: entry.defaults === undefined ? undefined : { ...entry.defaults },
    props: (entry.props ?? []).map((field, at) => ({
      id: `p${at + 1}`,
      key: field.key,
      label: field.label,
      kind: field.type === 'number' || field.type === 'boolean' || field.type === 'enum' ? field.type : 'text',
      nullable: field.type === 'number' && field.nullable === true,
      // A file is read without a check of its choices, so one can come with no options at all.
      options: field.type === 'enum' ? ((field.options as Option[] | undefined) ?? []).map((option, index) => ({ id: `o${index + 1}`, label: option.label, value: option.value })) : [],
    })),
  }
}

/** A new block type, not saved yet: a service, in the colour a service is drawn. */
export function freshDraft(): BlockDraft {
  const first = EXTENDABLE_KINDS[0]!
  return { type: '', label: '', icon: '', colour: first.colour, category: '', extends: first.type, defaults: undefined, props: [] }
}

/** Whether two drafts hold the same thing, whatever was typed and taken back. */
export function sameDraft(one: BlockDraft, other: BlockDraft): boolean {
  return JSON.stringify(one) === JSON.stringify(other)
}

/**
 * The entry for the file, or what is still wrong with the draft. A type that is saved keeps its id; a new one gets
 * an id made from its name, numbered where a type, a pack or a block on the canvas already has it. Nothing is
 * returned that the file's schema would refuse.
 */
export function entryOf(draft: BlockDraft, context: DraftContext): DraftResult {
  const { defined, packs, nodes } = context
  const problems: Record<string, string> = {}

  const label = draft.label.trim()
  // Every other type the drawing can add. The active packs hold the drawing's own types too (the store makes a pack of
  // them), so the type being changed is left out by its id, wherever it is listed.
  const others = [...defined, ...packs.flatMap((pack) => pack.palette ?? [])].filter((one) => one.type !== draft.type)
  // A kind that is only a base is not in the block picker, so a team's type can share its name and still be told apart.
  const named = others.find((one) => !one.baseOnly && nameKey(one.label) === nameKey(label))
  if (label === '') problems.label = 'Give the block type a name.'
  else if ([...label].length > NAME_MAX_LENGTH) problems.label = `Use ${NAME_MAX_LENGTH} characters or fewer for the name.`
  else if (named) problems.label = `"${named.label}" is already the name of another block type. Choose a different name.`
  if (draft.colour === '') problems.colour = 'Choose a colour.'
  const kind = draft.extends
  if (kind === '') problems.extends = 'Choose what this block is a kind of.'

  const spokenFor = new Set([...others.map((one) => one.type), ...nodes.map((node) => node.type)])
  const type = draft.type !== '' ? draft.type : freeId(typeIdOf(label), spokenFor)
  const category = draft.category.trim() || EXTENDABLE_KINDS.find((one) => one.type === kind)?.category || paletteEntry(packs, kind)?.category || OWN_CATEGORY

  // Keys already spoken for: every field the kind it extends gives a block (its own, those of what it extends, and what
  // the packs add to it), the key of every property already saved, wherever it stands in the list, and every key a
  // drawn block has a value under: a value left by a property since removed is not one of the new property.
  const kindFields = fieldsOfNode(packs, kind)
  // A type defined from this one has its own properties beside the ones it gets from here.
  const subtypes = draft.type === '' ? [] : defined.filter((one) => one.type !== draft.type && isKindOf(packs, one.type, draft.type))
  const subtypeProps = subtypes.flatMap((one) => one.props ?? [])
  const heldKeys = drawnOf(nodes, packs, draft.type).flatMap((node) => Object.keys(node.props))
  const keys = new Set([...[...kindFields, ...subtypeProps].map((field) => field.key), ...heldKeys, ...draft.props.flatMap((one) => (one.key === '' ? [] : [one.key]))])
  const labels = new Map<string, string>()
  const props = draft.props.map((prop): PropField => {
    const at = `prop-${prop.id}`
    const text = prop.label.trim()
    if (text === '') problems[`${at}-label`] = 'Give the property a label.'
    else if (labels.has(nameKey(text))) problems[`${at}-label`] = `Another property of this block type is already called "${labels.get(nameKey(text))}".`
    else labels.set(nameKey(text), text)
    const key = prop.key !== '' ? prop.key : freeId(typeIdOf(text), keys)
    keys.add(key)
    if (prop.kind === 'number') return prop.nullable ? { key, label: text, type: 'number', nullable: true } : { key, label: text, type: 'number' }
    if (prop.kind !== 'enum') return { key, label: text, type: prop.kind }
    const options = optionsOf(prop, at, problems)
    if (options.length < 2) problems[`${at}-option-add`] = 'A choice needs at least two options.'
    else if (options.length > OPTIONS_MAX) problems[`${at}-option-add`] = `A choice has ${OPTIONS_MAX} options at most.`
    return { key, label: text, type: 'enum', options }
  })
  if (draft.props.length > PROPS_MAX) problems['prop-add'] = `A block type has ${PROPS_MAX} properties at most.`

  const before = defined.find((one) => one.type === draft.type)
  if (before !== undefined && kind !== '' && kind !== before.extends) {
    // Two fields under one key would share a value, and only one of them could read it.
    const saved = new Set([...draft.props.map((one) => one.key), ...subtypeProps.map((one) => one.key)])
    const shared = kindFields.find((field) => saved.has(field.key))
    const own = shared && (props.find((one) => one.key === shared.key) ?? subtypeProps.find((one) => one.key === shared.key))
    if (own) problems.extends = `This kind already has a field stored under the same key as the property "${own.label}". Remove that property first, or keep the kind.`
  }

  if (Object.keys(problems).length > 0) return { ok: false, problems }
  const fieldsBefore = before === undefined ? [] : [...(before.props ?? []), ...fieldsOfNode(packs, before.extends ?? '')]
  const defaults = keptDefaults(draft.defaults ?? {}, [...props, ...kindFields], new Set(fieldsBefore.map((field) => field.key)))
  const entry: PaletteEntry = {
    type,
    label,
    ...(draft.icon === '' ? {} : { icon: draft.icon }),
    colour: draft.colour,
    category,
    extends: kind,
    ...(draft.defaults === undefined ? {} : { defaults }),
    ...(props.length > 0 ? { props } : {}),
  }
  // A field would show a value it cannot hold, and the file would not open once the type is removed and its blocks are
  // left as plain ones.
  const misfit = draft.type === '' ? null : findMisfit(nodes, packs, entry)
  if (misfit !== null) {
    const at = props.findIndex((field) => field.key === misfit.field.key)
    const place = at === -1 ? 'extends' : `prop-${draft.props[at]!.id}-kind`
    const problem = misfit.holder === 'block'
      ? `The block "${misfit.name}" has a value for "${misfit.field.label}" that this change would not allow. Change or clear it on that block first.`
      : `The block type "${misfit.name}" extends this one and starts with a value for "${misfit.field.label}" that this change would not allow. Keep what that value needs.`
    return { ok: false, problems: { [place]: problem } }
  }
  return { ok: true, entry }
}

/** The options of a choice as the file has them. What is wrong with one is said at that option. */
function optionsOf(prop: PropDraft, at: string, problems: Record<string, string>): Option[] {
  const values = new Set(prop.options.flatMap((one) => (one.value === null ? [] : [one.value])))
  const labels = new Map<string, string>()
  return prop.options.map((option) => {
    const text = option.label.trim()
    const said = `${at}-option-${option.id}`
    if (text === '') problems[said] = 'Give the option a label.'
    else if (labels.has(nameKey(text))) problems[said] = `Another option is already called "${labels.get(nameKey(text))}".`
    else labels.set(nameKey(text), text)
    const value = option.value ?? freeId(typeIdOf(text), values)
    values.add(value)
    return { value, label: text }
  })
}

/**
 * Returns the defaults without those the change leaves no field for, or a field that does not take them. A default that
 * had no field before either belongs to a pack that is switched off, and is kept. The order of the file is kept.
 */
function keptDefaults(defaults: Props, fields: readonly PropField[], keysBefore: ReadonlySet<string>): Props {
  return Object.fromEntries(Object.entries(defaults).filter(([key, value]) => {
    // A property of the type itself comes first, and hides one of the same key in its kind.
    const field = fields.find((one) => one.key === key)
    return field === undefined ? !keysBefore.has(key) : value !== undefined && fieldAccepts(field, value)
  }))
}

/** A name as one name is compared with another: apart in case and in the room between its words only. */
function nameKey(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}

/** A property not written yet, with an id of its own among the draft's. */
export function newProp(draft: BlockDraft): PropDraft {
  return { id: nextId('p', new Set(draft.props.map((one) => one.id))), key: '', label: '', kind: 'boolean', nullable: true, options: [] }
}

/** An option not written yet, with an id of its own among the property's. */
export function newOption(prop: PropDraft): OptionDraft {
  return { id: nextId('o', new Set(prop.options.map((one) => one.id))), label: '', value: null }
}

/** The property as another kind of value. A choice starts with two empty options, the least it needs; one made a choice again keeps the options it had. */
export function withKind(prop: PropDraft, kind: PropKind): PropDraft {
  if (kind === prop.kind) return prop
  if (kind !== 'enum' || prop.options.length > 0) return { ...prop, kind }
  const first = { ...prop, kind, options: [newOption({ ...prop, options: [] })] }
  return { ...first, options: [...first.options, newOption(first)] }
}

/** The first of p1, p2 and so on that nothing in `taken` has. */
function nextId(prefix: string, taken: ReadonlySet<string>): string {
  let number = 1
  while (taken.has(`${prefix}${number}`)) number++
  return `${prefix}${number}`
}
