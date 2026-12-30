import { sameValue } from './designDiff.ts'
import { asProps, isRecord } from '../model/guards.ts'
import { takenIds } from '../model/defaults.ts'
import type { Model, ModelEdge, ModelNode, Props } from '../model/types.ts'
import { InputError } from './inputError.ts'

/*
 * A proposal is either one diagram object or a patch over the file it would replace. A patch names
 * its own format version, apart from the file's base revision, and holds typed operations: add,
 * remove and update of one block or connection. It is applied to a copy in memory, every operation
 * and every reference is checked, and nothing is returned unless all of it holds.
 */

/** The patch format this server reads. */
export const PATCH_VERSION = 1

/** The fields of a block that are not its properties. */
export const BLOCK_FIELDS = ['name', 'type', 'notes', 'parent', 'layer', 'locked', 'opens', 'standIn', 'about'] as const

/** The same for a connection. */
export const CONNECTION_FIELDS = ['from', 'to', 'line', 'label'] as const

/** What a preview changed, by the ids it changed and the properties of each: what #196 and #194 read. */
export type ChangedEntities = {
  blocksAdded: string[]
  blocksRemoved: string[]
  blocksChanged: { id: string; fields: string[] }[]
  connectionsAdded: string[]
  connectionsRemoved: string[]
  connectionsChanged: { id: string; fields: string[] }[]
}

/** Whether a proposal is a patch rather than a whole diagram: it says its own version. */
export function isPatch(value: unknown): boolean {
  return isRecord(value) && 'patchVersion' in value
}

/** Structured category for an operation refusal, free of user-supplied ids, keys or values. */
export type OperationErrorReason =
  | 'missing_block'
  | 'missing_connection'
  | 'duplicate_id'
  | 'missing_property'
  | 'invalid_props'
  | 'invalid_operation'

class OperationCause extends InputError {
  readonly reason: OperationErrorReason

  constructor(reason: OperationErrorReason, message: string) {
    super(`proposal: ${message}`)
    this.reason = reason
  }
}

/** Preserve the location and safe reason separately from the message, which can include user-supplied ids. */
export class OperationError extends InputError {
  readonly index: number
  readonly reason?: OperationErrorReason

  constructor(index: number, cause: InputError, reason?: OperationErrorReason) {
    super(cause.lines)
    this.index = index
    this.reason = reason
  }
}

function rejectPatch(reason: string): never {
  throw new InputError(`proposal: ${reason}`)
}

function rejectOperation(reason: OperationErrorReason, message: string): never {
  throw new OperationCause(reason, message)
}

/** Properties a proposal sets: an object of JSON values, refused rather than trimmed when one is not. */
function propsOf(value: unknown, where: string): Props {
  if (!isRecord(value)) rejectOperation('invalid_props', `${where}: "props" must be an object`)
  const props = asProps(value)
  if (Object.keys(props).length !== Object.keys(value).length) rejectOperation('invalid_props', `${where}: every property must be a JSON value`)
  return props
}

/**
 * The diagram a patch makes of a base, applied to a copy that the base is never changed through.
 * Throws InputError for an unsupported version, an operation that does not hold, or a result with a
 * reference that goes nowhere: a patch is taken whole or not at all.
 */
export function applyPatch(base: Model, patch: unknown): Model {
  if (!isRecord(patch)) rejectPatch('a patch must be an object')
  if (patch.patchVersion !== PATCH_VERSION) rejectPatch(`patchVersion ${JSON.stringify(patch.patchVersion)} is not supported; this server reads ${PATCH_VERSION}`)
  if (!Array.isArray(patch.operations)) rejectPatch('a patch needs an operations array')

  const next = structuredClone(base)
  patch.operations.forEach((operation, at) => {
    try {
      applyOperation(next, operation, at)
    } catch (error) {
      if (error instanceof InputError) throw new OperationError(at, error, error instanceof OperationCause ? error.reason : undefined)
      throw error
    }
  })
  const problems = referenceProblems(next)
  if (problems.length > 0) rejectPatch(problems.join('; '))
  return next
}

/** A connection, a parent or a layer that names something the diagram does not have. */
function referenceProblems(diagram: Pick<Model, 'nodes' | 'edges'> & { layers?: Model['layers'] }): string[] {
  const ids = new Set(diagram.nodes.map((node) => node.id))
  const types = new Map(diagram.nodes.map((node) => [node.id, node.type]))
  const layers = new Set((diagram.layers ?? []).map((layer) => layer.id))
  const problems: string[] = []
  for (const edge of diagram.edges) {
    if (!ids.has(edge.from)) problems.push(`connection "${edge.id}" starts at "${edge.from}", which is not a block`)
    if (!ids.has(edge.to)) problems.push(`connection "${edge.id}" ends at "${edge.to}", which is not a block`)
  }
  for (const node of diagram.nodes) {
    if (node.parent !== undefined) {
      if (!ids.has(node.parent)) problems.push(`block "${node.id}" is inside "${node.parent}", which is not a block`)
      else if (types.get(node.parent) !== 'group') problems.push(`block "${node.id}" is inside "${node.parent}", which is not a group`)
    }
    if (node.layer !== undefined && !layers.has(node.layer)) problems.push(`block "${node.id}" is in layer "${node.layer}", which the diagram does not have`)
  }
  return problems
}

function applyOperation(diagram: Model, operation: unknown, at: number): void {
  const where = `operations[${at}]`
  if (!isRecord(operation)) rejectPatch(`${where}: must be an object`)
  const target = operation.target
  if (target !== 'block' && target !== 'connection') rejectPatch(`${where}: "target" must be "block" or "connection"`)
  if (operation.op === 'add') return addOperation(diagram, target, operation.value, where)
  if (operation.op === 'remove') return removeOperation(diagram, target, operation.id, where)
  if (operation.op === 'update') return updateOperation(diagram, target, operation, where)
  rejectPatch(`${where}: "op" must be "add", "remove" or "update"`)
}

/** One element by id, refusing an id that names nothing. */
function elementAt(diagram: Model, target: 'block' | 'connection', id: unknown, where: string): ModelNode | ModelEdge {
  if (typeof id !== 'string' || id === '') rejectOperation('invalid_operation', `${where}: "id" must be a non-empty string`)
  const found = target === 'block' ? diagram.nodes.find((node) => node.id === id) : diagram.edges.find((edge) => edge.id === id)
  if (found === undefined) rejectOperation(target === 'block' ? 'missing_block' : 'missing_connection', `${where}: there is no ${target} "${id}"`)
  return found
}

function addOperation(diagram: Model, target: 'block' | 'connection', value: unknown, where: string): void {
  if (!isRecord(value)) rejectOperation('invalid_operation', `${where}: "value" must be an object`)
  const id = value.id
  if (typeof id !== 'string' || id === '') rejectOperation('invalid_operation', `${where}: "value.id" must be a non-empty string`)
  // Everything the drawing still refers to holds its id: blocks and connections, and what a dismissed question, a record or a decision binding names.
  if (takenIds(diagram).has(id)) rejectOperation('duplicate_id', `${where}: the id "${id}" is already used or still referred to`)
  if (target === 'block') {
    if (typeof value.type !== 'string' || value.type === '') rejectPatch(`${where}: "value.type" must be a non-empty string`)
    if (typeof value.name !== 'string') rejectPatch(`${where}: "value.name" must be a string`)
    const props = value.props === undefined ? {} : propsOf(value.props, where)
    diagram.nodes.push({ ...(value as unknown as ModelNode), props })
    return
  }
  if (typeof value.from !== 'string' || typeof value.to !== 'string') rejectPatch(`${where}: a connection needs a "from" and a "to" block id`)
  const props = value.props === undefined ? {} : propsOf(value.props, where)
  diagram.edges.push({ ...(value as unknown as ModelEdge), props })
}

function removeOperation(diagram: Model, target: 'block' | 'connection', id: unknown, where: string): void {
  elementAt(diagram, target, id, where)
  if (target === 'block') diagram.nodes = diagram.nodes.filter((node) => node.id !== id)
  else diagram.edges = diagram.edges.filter((edge) => edge.id !== id)
}

/**
 * An update merges into the element: a property of `changes.props` replaces that property and the
 * others stay, `removeProps` takes named properties away, and any other field is replaced whole.
 * What each field may hold is left to the diagram's schema, which the preview runs before it answers.
 */
function updateOperation(diagram: Model, target: 'block' | 'connection', operation: Record<string, unknown>, where: string): void {
  const element = elementAt(diagram, target, operation.id, where)
  const changes = operation.changes
  const removeProps = operation.removeProps
  if (changes === undefined && removeProps === undefined) rejectPatch(`${where}: an update needs "changes" or "removeProps"`)
  const fields = target === 'block' ? BLOCK_FIELDS : CONNECTION_FIELDS

  if (changes !== undefined) {
    if (!isRecord(changes)) rejectPatch(`${where}: "changes" must be an object`)
    for (const key of Object.keys(changes)) {
      if (key === 'id') rejectPatch(`${where}: "id" cannot be changed`)
      if (key !== 'props' && !(fields as readonly string[]).includes(key)) rejectPatch(`${where}: "${key}" is not a field of a ${target}`)
    }
    const { props, ...rest } = changes
    for (const [key, value] of Object.entries(rest)) {
      if (value === undefined) Reflect.deleteProperty(element, key)
      else Reflect.set(element, key, value)
    }
    if (props !== undefined) element.props = { ...element.props, ...propsOf(props, where) }
  }

  if (removeProps !== undefined) {
    if (!Array.isArray(removeProps) || removeProps.some((key) => typeof key !== 'string')) rejectPatch(`${where}: "removeProps" must be a list of property names`)
    for (const key of removeProps) {
      if (typeof key !== 'string' || !(key in element.props)) rejectOperation('missing_property', `${where}: the ${target} has no property "${String(key)}"`)
      delete element.props[key]
    }
  }
}

/** The fields of one element that differ, with a property written as `props.<key>`. */
function changedFields(before: ModelNode | ModelEdge, after: ModelNode | ModelEdge, fields: readonly string[]): string[] {
  const changed = fields.filter((field) => !sameValue(before[field as keyof typeof before], after[field as keyof typeof after]))
  const keys = new Set([...Object.keys(before.props), ...Object.keys(after.props)])
  for (const key of keys) if (!sameValue(before.props[key], after.props[key])) changed.push(`props.${key}`)
  return changed
}

function changedOf<T extends ModelNode | ModelEdge>(
  before: readonly T[],
  after: readonly T[],
  fields: readonly string[],
): { added: string[]; removed: string[]; changed: { id: string; fields: string[] }[] } {
  const was = new Map(before.map((one) => [one.id, one]))
  const is = new Map(after.map((one) => [one.id, one]))
  return {
    added: [...is.keys()].filter((id) => !was.has(id)).sort(),
    removed: [...was.keys()].filter((id) => !is.has(id)).sort(),
    changed: [...is].flatMap(([id, one]) => {
      const other = was.get(id)
      if (other === undefined) return []
      const changed = changedFields(other, one, fields)
      return changed.length === 0 ? [] : [{ id, fields: changed }]
    }),
  }
}

/** What changed between the file and the previewed diagram, by entity and property. */
export function changedBetween(before: Model, after: Model): ChangedEntities {
  const blocks = changedOf(before.nodes, after.nodes, BLOCK_FIELDS)
  const connections = changedOf(before.edges, after.edges, CONNECTION_FIELDS)
  return {
    blocksAdded: blocks.added,
    blocksRemoved: blocks.removed,
    blocksChanged: blocks.changed,
    connectionsAdded: connections.added,
    connectionsRemoved: connections.removed,
    connectionsChanged: connections.changed,
  }
}
