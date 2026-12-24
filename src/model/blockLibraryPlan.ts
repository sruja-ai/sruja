import type { PackManifest, PaletteEntry, PropField } from '../packs/types.ts'
import type { BlockLibrary, LibraryBlock } from './blockLibrary.ts'
import { blockShapeValue, setBlockShape } from './blockShapes.ts'
import { findMisfit } from './customTypeValues.ts'
import { CUSTOM_BLOCK_LIMIT } from './defaults.ts'
import { contentChecksum, stableText } from './stableText.ts'
import { plural } from './summary.ts'
import type { BlockSource, JsonValue, Model } from './types.ts'

/** What adding a library does to one of its block types. */
export type BlockTypeChange = {
  type: string
  label: string
  status: 'new' | 'unchanged' | 'changed' | 'conflict'
  /** What is different, or why the type is in conflict. */
  details: string[]
  /** How many blocks of the diagram are of this type. */
  usedBy: number
}

export type BlockLibraryPlan = {
  library: BlockLibrary
  changes: BlockTypeChange[]
  /** Labels of the types that came from this library and that this version of it does not have. They stay in the diagram. */
  notInLibrary: string[]
  /** The versions of this library the diagram has types from. */
  versionsHere: string[]
  /** Why the library cannot be added, or null when it can. */
  problem: string | null
  /** Whether the diagram already has all of this version. */
  upToDate: boolean
}

/** Returns what adding a library to a diagram would do. `packs` are the packs the diagram uses. The diagram is not changed. */
export function planBlockLibrary(model: Model, library: BlockLibrary, packs: readonly PackManifest[]): BlockLibraryPlan {
  const defined = model.blocks ?? []
  const offered = new Set(library.blocks.map((entry) => entry.type))
  const changes = library.blocks.map((entry) => changeOf(model, library, entry, defined.filter((own) => own.type === entry.type), packs))
  const fromHere = defined.flatMap((entry) => {
    const source = sourceOf(model, entry)
    return source?.library === library.id ? [{ entry, source }] : []
  })

  return {
    library,
    changes,
    notInLibrary: fromHere.filter(({ entry }) => !offered.has(entry.type)).map(({ entry }) => entry.label),
    versionsHere: [...new Set(fromHere.map(({ source }) => source.version))],
    problem: problemOf(changes, defined.length),
    upToDate: changes.every((change) => change.status === 'unchanged') && library.blocks.every((entry) => !takesSource(sourceOf(model, entry), library)),
  }
}

function problemOf(changes: readonly BlockTypeChange[], definedCount: number): string | null {
  const conflicts = changes.filter((change) => change.status === 'conflict').length
  if (conflicts > 0) return `Nothing can be added while ${plural(conflicts, 'type')} ${conflicts === 1 ? 'is' : 'are'} in conflict. Remove the type from the diagram, or give it another id in the library.`
  const total = definedCount + changes.filter((change) => change.status === 'new').length
  if (total > CUSTOM_BLOCK_LIMIT && total > definedCount) return `This would make ${total} custom block types, and a diagram has ${CUSTOM_BLOCK_LIMIT} at most. Remove ${total - CUSTOM_BLOCK_LIMIT} first.`
  return null
}

const recordedSource = (model: Model, type: string): BlockSource | undefined =>
  model.blockSources !== undefined && Object.hasOwn(model.blockSources, type) ? model.blockSources[type] : undefined

/**
 * Returns the library a type came from, or undefined when the type is the diagram's own. One changed since it was added
 * is its own too: a version of the app from before sources keeps the record when a type is removed and defined again.
 */
export function sourceOf(model: Model, entry: PaletteEntry): BlockSource | undefined {
  const source = recordedSource(model, entry.type)
  return source?.checksum === contentChecksum(libraryBlockOf(model, entry)) ? source : undefined
}

/** Whether a type now gets this library as its source. One with the same content from another library keeps its own. */
const takesSource = (source: BlockSource | undefined, library: BlockLibrary): boolean =>
  source === undefined || (source.library === library.id && (source.version !== library.version || source.name !== library.name))

function changeOf(model: Model, library: BlockLibrary, entry: LibraryBlock, definitions: readonly PaletteEntry[], packs: readonly PackManifest[]): BlockTypeChange {
  const change = { type: entry.type, label: entry.label, usedBy: model.nodes.filter((node) => node.type === entry.type).length }
  const [existing] = definitions
  if (existing === undefined) {
    const pack = packs.find((candidate) => candidate.id !== 'custom' && candidate.palette?.some((other) => other.type === entry.type))
    return pack ? { ...change, status: 'conflict', details: [`"${entry.type}" is already a type of the pack "${pack.name}"`] } : { ...change, status: 'new', details: [] }
  }
  // Which of them the diagram means is not known, so neither is replaced.
  if (definitions.length > 1) return { ...change, status: 'conflict', details: [`"${entry.type}" is defined ${definitions.length} times in this diagram`] }
  const details = differences(libraryBlockOf(model, existing), entry)
  if (details.length === 0) return { ...change, status: 'unchanged', details }
  const source = sourceOf(model, existing)
  if (source?.library === library.id) {
    const misfit = findMisfit(model.nodes, packs, entry, library.blocks)
    return { ...change, status: 'changed', details: misfit ? [...details, `the ${misfit.holder === 'block' ? 'block' : 'block type'} "${misfit.name}" has a value for "${misfit.field.label}" that this version does not take`] : details }
  }
  const recorded = recordedSource(model, entry.type)
  const origin = source ? `came from the library "${source.name}"` : recorded ? `was changed in this diagram after it came from the library "${recorded.name}"` : 'was defined in this diagram'
  return { ...change, status: 'conflict', details: [`"${entry.type}" ${origin} and is different here`, ...details] }
}

const FIELDS = [['label', 'name'], ['extends', 'kind'], ['category', 'category'], ['colour', 'colour'], ['icon', 'icon'], ['shape', 'shape']] as const

/** Returns a line for each difference between the type a diagram has and the one a library has. */
function differences(before: LibraryBlock, after: LibraryBlock): string[] {
  const fields = FIELDS.flatMap(([key, name]) => {
    const fallback = key === 'shape' ? 'card' : 'none'
    return before[key] === after[key] ? [] : [`${name}: ${before[key] ?? fallback} → ${after[key] ?? fallback}`]
  })
  const lines = [...fields, ...defaultDifferences(before, after), ...propertyDifferences(before.props ?? [], after.props ?? [])]
  // The order of the properties is the order of the form.
  if (lines.length === 0 && stableText(before.props ?? []) !== stableText(after.props ?? [])) lines.push('the order of the properties is different')
  return lines
}

function defaultDifferences(before: PaletteEntry, after: PaletteEntry): string[] {
  const had = new Map<string, JsonValue>(Object.entries(before.defaults ?? {}))
  const has = new Map<string, JsonValue>(Object.entries(after.defaults ?? {}))
  return [...new Set([...had.keys(), ...has.keys()])].flatMap((key) => {
    const [from, to] = [stableText(had.get(key)), stableText(has.get(key))]
    return from === to ? [] : [`default of ${key}: ${from} → ${to}`]
  })
}

function propertyDifferences(before: readonly PropField[], after: readonly PropField[]): string[] {
  const had = new Map(before.map((field) => [field.key, field]))
  const has = new Map(after.map((field) => [field.key, field]))
  return [
    ...after.flatMap((field) => {
      const old = had.get(field.key)
      if (old === undefined) return [`property added: ${field.label}`]
      if (stableText(old) === stableText(field)) return []
      return [`property changed: ${old.label}${old.label === field.label ? '' : ` → ${field.label}`}${old.type === field.type ? '' : `, ${old.type} → ${field.type}`}`]
    }),
    ...before.filter((field) => !has.has(field.key)).map((field) => `property removed: ${field.label}`),
  ]
}

const STATUS_WORDS: Record<BlockTypeChange['status'], string> = { new: 'New', unchanged: 'Unchanged', changed: 'Changed', conflict: 'Conflict' }

/** Returns the preview of a plan, line by line. The browser and the command line both show these lines. */
export function blockLibraryPlanLines(plan: BlockLibraryPlan): string[] {
  const { library, changes, notInLibrary, versionsHere } = plan
  const changed = changes.filter((change) => change.status === 'changed')
  const affected = changed.reduce((sum, change) => sum + change.usedBy, 0)
  return [
    ...(versionsHere.length > 0 ? [`This diagram has types from version ${versionsHere.join(', ')}. The library is version ${library.version}.`] : []),
    ...changes.map((change) => {
      const used = change.usedBy > 0 ? ` (used by ${plural(change.usedBy, 'block')})` : ''
      return `${STATUS_WORDS[change.status]}: ${change.label}${used}${change.details.length > 0 ? `. ${change.details.join('; ')}` : ''}`
    }),
    ...notInLibrary.map((label) => `Not in this version, and kept: ${label}`),
    ...(affected > 0 ? ['Blocks already drawn keep the values they have.'] : []),
    ...(plan.problem ? [plan.problem] : plan.upToDate ? ['The diagram already has all of this version.'] : []),
  ]
}

/** Adds the types of a plan to the diagram it was made for, or updates them. Returns the same model when there is nothing to change or the plan has a problem. */
export function applyBlockLibrary(model: Model, plan: BlockLibraryPlan): Model {
  if (plan.problem !== null || plan.upToDate) return model
  const { library } = plan
  const incoming = new Map<string, PaletteEntry>()
  let changed = model
  for (const { shape, ...entry } of library.blocks) {
    incoming.set(entry.type, entry)
    changed = setBlockShape(changed, entry.type, shape)
  }
  const defined = model.blocks ?? []
  const known = new Map(defined.map((entry) => [entry.type, entry]))
  const taken = library.blocks.filter((entry) => {
    const existing = known.get(entry.type)
    const source = existing && sourceOf(model, existing)
    return source === undefined || source.library === library.id
  })
  const sourceFor = (entry: LibraryBlock): BlockSource => ({ library: library.id, name: library.name, version: library.version, checksum: contentChecksum(entry) })

  return {
    ...changed,
    blocks: [...defined.map((entry) => incoming.get(entry.type) ?? entry), ...[...incoming.values()].filter((entry) => !known.has(entry.type))],
    blockSources: { ...model.blockSources, ...Object.fromEntries(taken.map((entry) => [entry.type, sourceFor(entry)])) },
  }
}

/**
 * Returns a type as a library file has it: with the shape the diagram gives it, when it has one.
 * A shape from a newer version can be any JSON. It is given as text, because a deeply nested one
 * would overflow the stack in contentChecksum. A library refuses it either way.
 */
export function libraryBlockOf(model: Model, entry: PaletteEntry): LibraryBlock {
  const shape = blockShapeValue(model.blockShapes, entry.type)
  return shape === undefined ? entry : { ...entry, shape: typeof shape === 'string' ? shape : JSON.stringify(shape) }
}
