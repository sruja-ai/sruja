import type { JsonValue, Model, Props } from '../model/types.ts'
import { fieldsOfNode } from '../packs/properties.ts'
import { paletteEntry } from '../packs/resolve.ts'
import type { Option, PaletteEntry, PropField } from '../packs/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { EXTENDABLE_KINDS, freeId, typeIdOf } from './customBlocks.ts'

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
  /** The type of every block on the canvas. */
  drawnTypes: ReadonlySet<string>
}

/** The entry for the file, or what is still wrong with the draft. Each problem is keyed by the id of its field in the form. */
export type DraftResult = { ok: true; entry: PaletteEntry } | { ok: false; problems: Record<string, string> }

/** What the blocks drawn of a type hold, so the form can keep a change from unsetting it. */
export type HeldValues = {
  /** The keys that hold a value. */
  keys: ReadonlySet<string>
  /** For a choice, the values chosen, by key. */
  options: ReadonlyMap<string, ReadonlySet<string>>
}

/** The id of a field of the editor, from the key its problem is given under. */
export function fieldIdOf(key: string): string {
  return `custom-block-${key}`
}

/** A kind the editor offers to extend: a core kind, or the kind a saved type already extends. */
export type KindChoice = { type: string; label: string; category: string }

/** What the blocks drawn of a type hold when nothing does. */
export const NOTHING_HELD: HeldValues = { keys: new Set(), options: new Map() }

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
export function draftOf(entry: PaletteEntry): BlockDraft {
  return {
    type: entry.type,
    label: entry.label,
    icon: entry.icon ?? '',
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
      options: field.type === 'enum' ? field.options.map((option, index) => ({ id: `o${index + 1}`, label: option.label, value: option.value })) : [],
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
  const { defined, packs, drawnTypes } = context
  const problems: Record<string, string> = {}

  const label = draft.label.trim()
  // Every other type the drawing can add. The active packs hold the drawing's own types too (the store makes a pack of
  // them), so the type being changed is left out by its id, wherever it is listed.
  const others = [...defined, ...packs.flatMap((pack) => pack.palette ?? [])].filter((one) => one.type !== draft.type)
  const named = others.find((one) => nameKey(one.label) === nameKey(label))
  if (label === '') problems.label = 'Give the block type a name.'
  else if ([...label].length > NAME_MAX_LENGTH) problems.label = `Use ${NAME_MAX_LENGTH} characters or fewer for the name.`
  else if (named) problems.label = `"${named.label}" is already the name of another block type. Choose a different name.`
  if (draft.colour === '') problems.colour = 'Choose a colour.'
  const kind = draft.extends
  if (kind === '') problems.extends = 'Choose what this block is a kind of.'

  const spokenFor = new Set([...others.map((one) => one.type), ...drawnTypes])
  const type = draft.type !== '' ? draft.type : freeId(typeIdOf(label), spokenFor)
  const category = draft.category.trim() || EXTENDABLE_KINDS.find((one) => one.type === kind)?.category || paletteEntry(packs, kind)?.category || OWN_CATEGORY

  // Keys already spoken for: every field the kind it extends gives a block (its own, those of what it extends, and what
  // the packs add to it), and the key of every property already saved, wherever it stands in the list.
  const keys = new Set([...fieldsOfNode(packs, kind).map((field) => field.key), ...draft.props.flatMap((one) => (one.key === '' ? [] : [one.key]))])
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

  if (Object.keys(problems).length > 0) return { ok: false, problems }
  const defaults = keptDefaults(draft.defaults ?? {}, props)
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

/** What a fresh block starts with, as far as the properties still hold it: a value no property can hold is not a start for anything. The order of the file is kept. */
function keptDefaults(defaults: Props, props: readonly PropField[]): Props {
  const fields = new Map(props.map((field) => [field.key, field]))
  return Object.fromEntries(Object.entries(defaults).filter(([key, value]) => {
    const field = fields.get(key)
    return field !== undefined && holds(field, value)
  }))
}

function holds(field: PropField, value: JsonValue | undefined): boolean {
  switch (field.type) {
    case 'number':
      return typeof value === 'number'
    case 'boolean':
      return typeof value === 'boolean'
    case 'enum':
      return typeof value === 'string' && field.options.some((option) => option.value === value)
    case 'text':
      return typeof value === 'string'
    case 'multienum':
      return Array.isArray(value)
  }
}

/** A name as one name is compared with another: apart in case and in the room between its words only. */
function nameKey(text: string): string {
  return text.trim().replace(/\s+/g, ' ').toLowerCase()
}

/**
 * What the blocks drawn of a type hold: the keys with a value and, for a choice, the values chosen. What the type
 * gives every block counts where a block is drawn. Nothing when no block of the type is on the canvas.
 */
export function heldValuesOf(model: Model, entry: PaletteEntry | undefined): HeldValues {
  const keys = new Set<string>()
  const options = new Map<string, Set<string>>()
  const drawn = entry === undefined ? [] : model.nodes.filter((node) => node.type === entry.type)
  for (const props of [...drawn.map((node) => node.props), ...(drawn.length > 0 && entry !== undefined ? [entry.defaults ?? {}] : [])]) {
    for (const [key, value] of Object.entries(props)) {
      if (value === null || value === undefined) continue
      keys.add(key)
      if (typeof value !== 'string') continue
      const chosen = options.get(key) ?? new Set<string>()
      chosen.add(value)
      options.set(key, chosen)
    }
  }
  return { keys, options }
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
