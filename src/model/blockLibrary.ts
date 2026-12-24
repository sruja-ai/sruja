import type { Ajv2020, ValidateFunction } from 'ajv/dist/2020.js'
import { core } from '../packs/core/manifest.ts'
import { fieldsOfNode } from '../packs/properties.ts'
import type { PaletteEntry, PropField } from '../packs/types.ts'
import { BLOCK_LIBRARY_FORMAT, buildBlockLibrarySchema } from './blockLibrarySchema.ts'
import { libraryBlockOf } from './blockLibraryPlan.ts'
import { blockTypeSchema } from './blockTypeSchema.ts'
import { isRecord, isText } from './guards.ts'
import { propsSchema } from './propSchema.ts'
import { describeSchemaError } from './schemaErrors.ts'
import type { JsonValue, Model } from './types.ts'

export type LibraryBlock = PaletteEntry & { shape?: JsonValue }

/** Block types a team defines once and adds to many diagrams. */
export type BlockLibrary = {
  schemaVersion: typeof BLOCK_LIBRARY_FORMAT
  id: string
  name: string
  version: string
  maintainer?: string
  description?: string
  blocks: LibraryBlock[]
}

export type BlockLibraryDetails = Pick<BlockLibrary, 'id' | 'name' | 'version' | 'maintainer' | 'description'>

export type BlockLibraryResult = { ok: true; library: BlockLibrary } | { ok: false; errors: string[] }

const ROOT = 'the library'
const coreTypes = new Set((core.palette ?? []).map((entry) => entry.type))

type Compiled = { ajv: Ajv2020; validate: ValidateFunction }
let compiled: Promise<Compiled> | undefined

/** Compiles the library schema once. Ajv is loaded on demand, so it is not in the first load of the app. */
function compiledSchema(): Promise<Compiled> {
  compiled ??= import('ajv/dist/2020.js').then(({ Ajv2020 }) => {
    const ajv = new Ajv2020({ allErrors: true })
    return { ajv, validate: ajv.compile(buildBlockLibrarySchema()) }
  }).catch((error: unknown) => {
    // A load that did not finish may be tried again.
    compiled = undefined
    throw error
  })
  return compiled
}

/** Reads a block library from parsed JSON. Returns the library, or a line for each problem: nothing of a library with a problem is used. */
export async function parseBlockLibrary(input: unknown): Promise<BlockLibraryResult> {
  if (!isRecord(input)) return { ok: false, errors: [`${ROOT}: must be an object`] }
  // Said alone: a newer format can differ in every other field too.
  if (input.schemaVersion !== BLOCK_LIBRARY_FORMAT) {
    const found = input.schemaVersion === undefined ? 'is missing' : `is ${JSON.stringify(input.schemaVersion)}`
    return { ok: false, errors: [`schemaVersion: ${found}, and this version of the app reads ${BLOCK_LIBRARY_FORMAT}`] }
  }

  const { ajv, validate } = await compiledSchema()
  const formatErrors = validate(input) ? [] : (validate.errors ?? [])
  const errors = [...formatErrors.map((error) => describeSchemaError(error, ROOT)), ...contentProblems(ajv, input.blocks)]
  if (errors.length > 0) return { ok: false, errors }
  const library = input as BlockLibrary
  const blocks = library.blocks.map(({ shape, ...entry }) => shape === 'card' || shape === undefined ? entry : { ...entry, shape })
  return { ok: true, library: { ...library, blocks } }
}

/** A block type as a file has it: any field can be missing or of the wrong kind, which the schema reports. */
type UncheckedType = Partial<Record<keyof PaletteEntry, unknown>>

const isField = (value: unknown): value is PropField => isRecord(value) && isText(value.key) && isText(value.type)

/** Returns the problems the schema cannot describe. What the schema already refuses is skipped, so one problem hides no other. */
function contentProblems(ajv: Ajv2020, blocks: unknown): string[] {
  if (!Array.isArray(blocks)) return []
  const seen = new Set<string>()
  return blocks.flatMap((entry: unknown, at) => {
    if (!isRecord(entry)) return []
    const where = `blocks[${at}]`
    const problems = [...typeProblems(entry, where, seen), ...propertyProblems(entry, where), ...defaultProblems(ajv, entry, where)]
    if (isText(entry.type)) seen.add(entry.type)
    return problems
  })
}

/** Returns the problems with the id of a type and with the type it extends. `seen` has the ids before it. */
function typeProblems({ type, extends: base }: UncheckedType, where: string, seen: ReadonlySet<string>): string[] {
  const problems: string[] = []
  if (isText(type) && seen.has(type)) problems.push(`${where}.type: "${type}" is already the id of another type in this library`)
  if (isText(type) && coreTypes.has(type)) problems.push(`${where}.type: "${type}" is the id of a core type`)
  // One level only, so a type cannot extend itself, directly or through another.
  if (isText(base) && !coreTypes.has(base)) problems.push(`${where}.extends: "${base}" is not a core type`)
  return problems
}

const coreFieldsOf = (base: unknown): PropField[] => (isText(base) ? fieldsOfNode([core], base) : [])
const hasNoOptions = (field: PropField): boolean => field.type === 'enum' && (field.options === undefined || (Array.isArray(field.options) && field.options.length === 0))

/** Returns the problems with the properties a type adds: a key used twice, one the core type has, or a choice with no options. */
function propertyProblems(entry: UncheckedType, where: string): string[] {
  if (!Array.isArray(entry.props)) return []
  const inherited = new Set(coreFieldsOf(entry.extends).map((field) => field.key))
  const seen = new Set<string>()
  return entry.props.flatMap((field: unknown, at) => {
    if (!isField(field)) return []
    const problems: string[] = []
    if (seen.has(field.key)) problems.push(`${where}.props[${at}].key: "${field.key}" is already a property of this type`)
    if (inherited.has(field.key)) problems.push(`${where}.props[${at}].key: "${field.key}" is already a property of ${String(entry.extends)}`)
    if (hasNoOptions(field)) problems.push(`${where}.props[${at}].options: must have at least one option`)
    seen.add(field.key)
    return problems
  })
}

/** Whether a property is well-formed, so that a default can be checked against it. */
const isUsableField = (ajv: Ajv2020, field: PropField): boolean => ajv.validate(blockTypeSchema.properties.props.items, field) === true && !hasNoOptions(field)

/** Returns the problems with the defaults of a type: a property it does not have, or a value the property does not take. */
function defaultProblems(ajv: Ajv2020, entry: UncheckedType, where: string): string[] {
  if (!isRecord(entry.defaults)) return []
  const added: unknown[] = Array.isArray(entry.props) ? entry.props : entry.props === undefined ? [] : [undefined]
  const usable = added.filter((field): field is PropField => isField(field) && isUsableField(ajv, field))
  // With part of the type unreadable, a default for no known property may belong to that part.
  const allKnown = usable.length === added.length && isText(entry.extends) && coreTypes.has(entry.extends)
  const validate = ajv.compile({ ...propsSchema([...coreFieldsOf(entry.extends), ...usable]), additionalProperties: !allKnown })
  if (validate(entry.defaults)) return []
  return (validate.errors ?? []).map((error) => `${where}.${describeSchemaError({ ...error, instancePath: `/defaults${error.instancePath}` }, ROOT)}`)
}

/** Makes a library of the block types a diagram defines. Returns the problems when one of them does not suit a library. */
export async function blockLibraryOf(model: Model, details: BlockLibraryDetails): Promise<BlockLibraryResult> {
  const filled = Object.fromEntries(Object.entries(details).filter(([, value]) => value !== undefined && value !== ''))
  // Through JSON, so a field held as undefined is absent, as it is in the file.
  return parseBlockLibrary(JSON.parse(JSON.stringify({ schemaVersion: BLOCK_LIBRARY_FORMAT, ...filled, blocks: model.blocks?.map((entry) => libraryBlockOf(model, entry)) ?? [] })))
}
