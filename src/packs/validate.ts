import { isRecord, isText } from '../model/guards.ts'
import { CONDITION_KEYS } from '../rules/conditions.ts'
import type { Severity } from '../rules/types.ts'
import type { PackManifest } from './types.ts'

export type ManifestCheck = { ok: true; pack: PackManifest } | { ok: false; errors: string[] }

const FIELD_TYPES = ['number', 'boolean', 'enum', 'multienum', 'text']
const SEVERITIES: readonly Severity[] = ['high', 'warn', 'info']
const LINK_TESTS = ['hasIncoming', 'hasOutgoing', 'from', 'to']

/**
 * Checks that something is a well-formed pack before any of it is used. A pack is contributed
 * code and data, so it is checked rather than trusted. When something is wrong it lists the
 * problems in plain words, each saying where in the pack it is.
 */
export function validateManifest(input: unknown): ManifestCheck {
  if (!isRecord(input)) return { ok: false, errors: ['the pack: must be an object'] }
  const errors: string[] = []

  for (const key of ['id', 'name', 'version', 'description'] as const) text(input[key], key, errors)
  if (input.id === '') errors.push('id: must not be empty')
  for (const key of ['author', 'licence', 'notice'] as const) {
    if (input[key] !== undefined) text(input[key], key, errors)
  }
  if (input.requires !== undefined && !(Array.isArray(input.requires) && input.requires.every(isText))) errors.push('requires: must be an array of pack ids')

  list(input.palette, 'palette', errors)?.forEach((entry, index) => checkEntry(entry, `palette[${index}]`, errors))
  if (input.edges !== undefined) checkEdges(input.edges, 'edges', errors)
  list(input.propertyExtensions, 'propertyExtensions', errors)?.forEach((extension, index) => checkExtension(extension, `propertyExtensions[${index}]`, errors))
  list(input.rules, 'rules', errors)?.forEach((rule, index) => checkRule(rule, `rules[${index}]`, errors))
  list(input.suggestions, 'suggestions', errors)?.forEach((suggestion, index) => checkSuggestion(suggestion, `suggestions[${index}]`, errors))
  list(input.layers, 'layers', errors)?.forEach((layer, index) => checkLayer(layer, `layers[${index}]`, errors))
  list(input.starters, 'starters', errors)?.forEach((starter, index) => checkStarter(starter, `starters[${index}]`, errors))
  list(input.examples, 'examples', errors)?.forEach((example, index) => checkExample(example, `examples[${index}]`, errors))

  // Every part has been looked at by now, so what is left has the shape the app expects.
  return errors.length === 0 ? { ok: true, pack: input as PackManifest } : { ok: false, errors }
}

function checkEntry(value: unknown, where: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${where}: must be an object`)
    return
  }
  for (const key of ['type', 'label', 'colour', 'category'] as const) text(value[key], `${where}.${key}`, errors)
  if (value.extends !== undefined) text(value.extends, `${where}.extends`, errors)
  if (value.summary !== undefined) text(value.summary, `${where}.summary`, errors)
  if (value.docs !== undefined && !(isText(value.docs) && /^https:\/\/[^\s]+\.[^\s]+/.test(value.docs))) {
    errors.push(`${where}.docs: must be an address of the web, beginning "https://"`)
  }
  if (value.defaults !== undefined && !isRecord(value.defaults)) errors.push(`${where}.defaults: must be an object`)
  checkFields(value.props, `${where}.props`, errors)
}

/** A suggestion names where it starts and where it goes, and says why. A weight must be a number, and not negative. */
function checkSuggestion(value: unknown, where: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${where}: must be an object`)
    return
  }
  for (const key of ['from', 'to', 'reason'] as const) text(value[key], `${where}.${key}`, errors)
  if (value.weight !== undefined && !(typeof value.weight === 'number' && value.weight >= 0)) errors.push(`${where}.weight: must be a number, 0 or more`)
}

function checkLayer(value: unknown, where: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${where}: must be an object`)
    return
  }
  for (const key of ['id', 'name'] as const) text(value[key], `${where}.${key}`, errors)
  if (value.order !== undefined && typeof value.order !== 'number') errors.push(`${where}.order: must be a number`)
  if (value.orientation !== undefined && !['column', 'row'].includes(value.orientation as string)) errors.push(`${where}.orientation: must be "column" or "row"`)
}

/** A piece to drop in needs the same three parts the clipboard holds. Its ids only need to be unique within the piece. */
function checkStarter(value: unknown, where: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${where}: must be an object`)
    return
  }
  for (const key of ['id', 'name'] as const) text(value[key], `${where}.${key}`, errors)
  if (value.description !== undefined) text(value.description, `${where}.description`, errors)
  const diagram: unknown = value.diagram
  if (!isRecord(diagram) || !Array.isArray(diagram.nodes) || !Array.isArray(diagram.edges) || !isRecord(diagram.layout)) {
    errors.push(`${where}.diagram: must hold "nodes", "edges" and "layout"`)
    return
  }
  const ids = named([...diagram.nodes, ...diagram.edges])
  if (ids === undefined) errors.push(`${where}.diagram: every block and connection needs an id`)
  else if (new Set(ids).size !== ids.length) errors.push(`${where}.diagram: two things share an id`)
}

/** The ids of some blocks and connections, or undefined when one of them is not an object with an id. */
function named(items: unknown[]): string[] | undefined {
  const ids: string[] = []
  for (const item of items) {
    if (!isRecord(item) || typeof item.id !== 'string') return undefined
    ids.push(item.id)
  }
  return ids
}

/** An example is a whole diagram, so it is checked like a file. Its ids only need to be unique within it. */
function checkExample(value: unknown, where: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${where}: must be an object`)
    return
  }
  for (const key of ['id', 'name'] as const) text(value[key], `${where}.${key}`, errors)
  if (value.description !== undefined) text(value.description, `${where}.description`, errors)
  if (!isRecord(value.model) || !Array.isArray(value.model.nodes) || !Array.isArray(value.model.edges)) {
    errors.push(`${where}.model: must hold "nodes" and "edges"`)
    return
  }
  const ids = named([...value.model.nodes, ...value.model.edges])
  if (ids === undefined) errors.push(`${where}.model: every block and connection needs an id`)
  else if (new Set(ids).size !== ids.length) errors.push(`${where}.model: two things share an id`)
}

function checkEdges(value: unknown, where: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${where}: must be an object`)
    return
  }
  if (value.defaults !== undefined && !isRecord(value.defaults)) errors.push(`${where}.defaults: must be an object`)
  checkFields(value.props, `${where}.props`, errors)
}

function checkExtension(value: unknown, where: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${where}: must be an object`)
    return
  }
  if (list(value.targets, `${where}.targets`, errors)?.length === 0) {
    errors.push(`${where}.targets: must name "node", "edge" or at least one block type`)
  }
  checkFields(value.props, `${where}.props`, errors)
}

function checkFields(value: unknown, where: string, errors: string[]): void {
  list(value, where, errors)?.forEach((field, index) => checkField(field, `${where}[${index}]`, errors))
}

function checkField(value: unknown, where: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${where}: must be an object`)
    return
  }
  text(value.key, `${where}.key`, errors)
  text(value.label, `${where}.label`, errors)
  if (!FIELD_TYPES.includes(value.type as string)) errors.push(`${where}.type: must be one of ${quoted(FIELD_TYPES)}`)
  if ((value.type === 'enum' || value.type === 'multienum') && !Array.isArray(value.options)) errors.push(`${where}.options: is missing`)
}

function checkRule(value: unknown, where: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${where}: must be an object`)
    return
  }
  text(value.id, `${where}.id`, errors)
  if (!SEVERITIES.includes(value.severity as Severity)) errors.push(`${where}.severity: must be one of ${quoted(SEVERITIES)}`)
  text(value.question, `${where}.question`, errors)
  text(value.why, `${where}.why`, errors)
  for (const key of ['suggestion', 'ref'] as const) {
    if (value[key] !== undefined) text(value[key], `${where}.${key}`, errors)
  }

  if (value.evaluate !== undefined && typeof value.evaluate !== 'function') {
    errors.push(`${where}.evaluate: must be a function`)
    return
  }
  // A rule written as code says for itself what it applies to.
  if (typeof value.evaluate === 'function') return

  if (list(value.appliesTo, `${where}.appliesTo`, errors)?.length === 0) {
    errors.push(`${where}.appliesTo: must name at least one block type, "node" or "edge"`)
  }
  if (value.when !== undefined) checkCondition(value.when, `${where}.when`, errors)
}

/** One condition, in the pack format or a policy's `when`: every part it names must be a comparison this app knows, and hold together. */
export function checkCondition(value: unknown, where: string, errors: string[]): void {
  if (!isRecord(value)) {
    errors.push(`${where}: must be an object`)
    return
  }
  const combinators = (['all', 'any', 'not'] as const).filter((key) => key in value)
  if (combinators.length > 0) {
    if (combinators.length > 1 || Object.keys(value).length > combinators.length) errors.push(`${where}: must hold only one of "all", "any" or "not"`)
    if ('not' in value) checkCondition(value.not, `${where}.not`, errors)
    for (const key of ['all', 'any'] as const) {
      list(value[key], `${where}.${key}`, errors)?.forEach((part, index) => checkCondition(part, `${where}.${key}[${index}]`, errors))
    }
    return
  }

  for (const key of Object.keys(value)) {
    if (!CONDITION_KEYS.includes(key)) errors.push(`${where}.${key}: is not a comparison this app knows`)
  }
  if (value.prop !== undefined) text(value.prop, `${where}.prop`, errors)
  if (value.prop === undefined && !LINK_TESTS.some((key) => key in value)) {
    errors.push(`${where}: must name a property ("prop") or ask about a connection`)
  }
  for (const key of ['in', 'includesAny'] as const) {
    if (value[key] !== undefined && !Array.isArray(value[key])) errors.push(`${where}.${key}: must be an array`)
  }
  for (const key of ['gt', 'gte', 'lt', 'lte'] as const) {
    if (value[key] !== undefined && typeof value[key] !== 'number') errors.push(`${where}.${key}: must be a number`)
  }
  for (const key of ['from', 'to'] as const) {
    if (value[key] !== undefined) checkCondition(value[key], `${where}.${key}`, errors)
  }
  for (const key of ['hasIncoming', 'hasOutgoing'] as const) {
    const filter = value[key]
    if (filter === undefined || filter === true) continue
    if (isRecord(filter)) checkCondition(filter, `${where}.${key}`, errors)
    else errors.push(`${where}.${key}: must be true, or a condition on the connection`)
  }
}

/** A list that may be left out. Nothing to look at when it is missing, and nothing usable when it is not a list. */
function list(value: unknown, where: string, errors: string[]): unknown[] | undefined {
  if (value === undefined) return []
  if (!Array.isArray(value)) {
    errors.push(`${where}: must be an array`)
    return undefined
  }
  return value
}

function text(value: unknown, where: string, errors: string[]): void {
  if (value === undefined) errors.push(`${where}: is missing`)
  else if (!isText(value)) errors.push(`${where}: must be text`)
}

const quoted = (words: readonly string[]): string => words.map((word) => `"${word}"`).join(', ')
