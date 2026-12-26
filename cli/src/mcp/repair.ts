import { Ajv2020 } from 'ajv/dist/2020.js'
import { isRecord } from '../../../src/model/guards.ts'
import { propsSchema } from '../../../src/model/propSchema.ts'
import type { Model } from '../../../src/model/types.ts'
import { fieldsOfEdge, fieldsOfNode } from '../../../src/packs/properties.ts'
import type { PackManifest, PropField } from '../../../src/packs/types.ts'
import { MAX_OPERATIONS } from '../limits.ts'
import { BLOCK_FIELDS, CONNECTION_FIELDS, PATCH_VERSION } from '../proposal.ts'
import type { OperationError } from '../proposal.ts'
import { operationDefs, operationSchemas } from './contract.ts'

export type Repair = { operationIndex?: number; pointer: string; expectedType: string; hint: string }

export const inputRepair: Repair = { pointer: '', expectedType: 'object', hint: 'Check the tool arguments against its input schema and use an allowed file.' }
export const proposalRepair: Repair = { pointer: '/proposal', expectedType: 'object', hint: 'Supply one valid diagram or an atomic patch. Check references against review_open.' }

// Compile just the selected branch. A oneOf error would include failures for five unrelated operations.
const validators = operationSchemas.map(schema => ({
  target: schema.properties.target?.const,
  op: schema.properties.op?.const,
  compile: () => new Ajv2020().compile({ $defs: operationDefs, ...schema }),
}))
const compiled = new Map<number, ReturnType<typeof validators[number]['compile']>>()

// Never copy arbitrary property names, values or validator messages into repair instructions.
const fields = new Set(['id', 'op', 'target', 'value', 'changes', 'removeProps', 'props', ...BLOCK_FIELDS, ...CONNECTION_FIELDS])

const MAX_POINTER = 160
const MAX_EXPECTED = 64
const MAX_HINT = 200

const bounded = (text: string, limit: number) => text.length <= limit ? text : text.slice(0, limit - 3) + '...'

function pointerAt(base: string, key: string): string {
  const full = `${base}/${key}`
  return full.length <= MAX_POINTER ? full : base
}

function fieldExpectation(field: PropField): { expectedType: string; hint: string } {
  switch (field.type) {
    case 'number': {
      const kind = field.step === 1 ? 'integer' : 'number'
      const expectedType = field.nullable ? `${kind} or null` : kind
      const range = field.min !== undefined && field.max !== undefined
        ? ` between ${field.min} and ${field.max}`
        : field.min !== undefined
          ? ` >= ${field.min}`
          : field.max !== undefined
            ? ` <= ${field.max}`
            : ''
      const nullable = field.nullable ? ' or null' : ''
      return {
        expectedType: bounded(expectedType, MAX_EXPECTED),
        hint: bounded(`Property "${field.key}" must be ${kind === 'integer' ? 'an integer' : 'a number'}${range}${nullable}.`, MAX_HINT),
      }
    }
    case 'boolean':
      return { expectedType: 'boolean', hint: bounded(`Property "${field.key}" must be a boolean.`, MAX_HINT) }
    case 'text':
      return { expectedType: 'string', hint: bounded(`Property "${field.key}" must be a string.`, MAX_HINT) }
    case 'enum': {
      const values = field.options.map((option) => option.value).join(', ')
      return { expectedType: 'string', hint: bounded(`Property "${field.key}" must be one of: ${values}.`, MAX_HINT) }
    }
    case 'multienum': {
      const values = field.options.map((option) => option.value).join(', ')
      return { expectedType: 'array', hint: bounded(`Property "${field.key}" must be an array of: ${values}.`, MAX_HINT) }
    }
  }
}

export function operationRepair(error: OperationError, patch?: Record<string, unknown>): Repair {
  const operationIndex = error.index
  const base = `/proposal/operations/${operationIndex}`
  const item = Array.isArray(patch?.operations) ? patch.operations[operationIndex] : undefined
  const propsPath = isRecord(item) && item.op === 'add' ? `${base}/value/props` : `${base}/changes/props`
  switch (error.reason) {
    case 'missing_block':
      return {
        operationIndex,
        pointer: `${base}/id`,
        expectedType: 'string',
        hint: 'Block id not found in base or earlier operations. Check ids from review_open.',
      }
    case 'missing_connection':
      return {
        operationIndex,
        pointer: `${base}/id`,
        expectedType: 'string',
        hint: 'Connection id not found in base or earlier operations. Check ids from review_open.',
      }
    case 'duplicate_id':
      return {
        operationIndex,
        pointer: `${base}/value/id`,
        expectedType: 'string',
        hint: 'Id already exists in base or earlier operations. Choose a unique id or use update.',
      }
    case 'missing_property':
      return {
        operationIndex,
        pointer: `${base}/removeProps`,
        expectedType: 'array',
        hint: 'Property is not set on this element. Only remove keys currently present.',
      }
    case 'invalid_props':
      return {
        operationIndex,
        pointer: propsPath,
        expectedType: 'object',
        hint: 'Every property value must be valid JSON (string, number, boolean, null, array, or object).',
      }
    default:
      return {
        operationIndex,
        pointer: base,
        expectedType: 'object',
        hint: 'Check the operation id, target, and fields against review_open and the schema.',
      }
  }
}

/** Attributes invalid block/connection property values to the offending patch operation without echoing private ids, keys or values. */
export function propertyRepair(patch: Record<string, unknown>, base: Model, packs: readonly PackManifest[]): Repair | undefined {
  if (!Array.isArray(patch.operations)) return undefined
  const nodeTypes = new Map(base.nodes.map((node) => [node.id, node.type]))
  const ajv = new Ajv2020()
  const edgeFields = fieldsOfEdge(packs)
  const edgeValidator = ajv.compile(propsSchema(edgeFields))
  const nodeValidators = new Map<string, { fields: PropField[]; validate: ReturnType<Ajv2020['compile']> }>()
  const validatorForNode = (type: string) => {
    const cached = nodeValidators.get(type)
    if (cached) return cached
    const nodeFields = fieldsOfNode(packs, type)
    const built = { fields: nodeFields, validate: ajv.compile(propsSchema(nodeFields)) }
    nodeValidators.set(type, built)
    return built
  }

  for (const [operationIndex, item] of patch.operations.entries()) {
    if (!isRecord(item) || (item.target !== 'block' && item.target !== 'connection')) continue
    if (item.op === 'remove' && item.target === 'block' && typeof item.id === 'string') {
      nodeTypes.delete(item.id)
      continue
    }
    const isAdd = item.op === 'add'
    const container = isAdd ? item.value : item.changes
    if (!isRecord(container)) continue

    let type: string | undefined
    if (item.target === 'block') {
      if (isAdd && typeof container.id === 'string' && typeof container.type === 'string') {
        type = container.type
        nodeTypes.set(container.id, type)
      } else if (!isAdd && typeof item.id === 'string') {
        type = typeof container.type === 'string' ? container.type : nodeTypes.get(item.id)
        if (typeof container.type === 'string') nodeTypes.set(item.id, container.type)
      }
    }

    if (!isRecord(container.props)) continue
    const propsBase = `/proposal/operations/${operationIndex}/${isAdd ? 'value' : 'changes'}/props`
    const target = item.target === 'block'
      ? (type === undefined ? undefined : validatorForNode(type))
      : { fields: edgeFields, validate: edgeValidator }
    if (!target || target.validate(container.props)) continue

    const error = target.validate.errors?.[0]
    const key = error?.instancePath.split('/')[1]
    const field = key === undefined ? undefined : target.fields.find((candidate) => candidate.key === key)
    if (field) {
      const { expectedType, hint } = fieldExpectation(field)
      return { operationIndex, pointer: pointerAt(propsBase, field.key), expectedType, hint }
    }
    return {
      operationIndex,
      pointer: propsBase,
      expectedType: 'object',
      hint: 'Check property values against the schema for this element type.',
    }
  }
  return undefined
}

export function patchRepair(patch: Record<string, unknown>, base: Model, packs: readonly PackManifest[]): Repair | undefined {
  if (patch.patchVersion !== PATCH_VERSION) return { pointer: '/proposal/patchVersion', expectedType: 'integer', hint: 'Patch version not supported. Use patchVersion 1.' }
  if (!Array.isArray(patch.operations) || patch.operations.length > MAX_OPERATIONS) {
    return { pointer: '/proposal/operations', expectedType: 'array', hint: `Supply at most ${MAX_OPERATIONS} operations.` }
  }
  if (Object.keys(patch).some(key => key !== 'patchVersion' && key !== 'operations' && key !== 'policyRecords')) {
    return { ...proposalRepair, hint: 'Keep only patchVersion and operations on the patch.' }
  }
  for (const [operationIndex, item] of patch.operations.entries()) {
    const at = (path: string, expectedType: string, hint: string): Repair =>
      ({ operationIndex, pointer: `/proposal/operations/${operationIndex}${path}`, expectedType, hint })
    if (!isRecord(item)) return at('', 'object', 'Supply one operation object.')
    if (item.target !== 'block' && item.target !== 'connection') return at('/target', 'string', 'Use block or connection.')
    const branch = validators.findIndex(v => v.target === item.target && v.op === item.op)
    if (branch < 0) return at('/op', 'string', 'Use add, remove or update.')
    const validate = compiled.get(branch) ?? validators[branch]!.compile()
    compiled.set(branch, validate)
    if (validate(item)) continue
    const error = validate.errors?.[0]
    if (!error) return at('', 'object', 'Check the operation schema.')
    const parts = error.instancePath.split('/').slice(1)
    if (parts[0] === 'value' && parts[1] === 'props') {
      const propRepair = propertyRepair(
        { patchVersion: PATCH_VERSION, operations: [item] },
        base,
        packs,
      )
      if (propRepair) {
        return {
          ...propRepair,
          operationIndex,
          pointer: propRepair.pointer.replace('/proposal/operations/0', `/proposal/operations/${operationIndex}`),
        }
      }
      return at('/value/props', 'object', 'Check property values against the schema for this element type.')
    }
    if (error.keyword === 'required') parts.push(error.params.missingProperty)
    const path = parts.length && parts.every(key => fields.has(key)) ? '/' + parts.join('/') : ''
    const field = parts.at(-1)
    const expected = error.keyword === 'type' ? error.params.type :
      field === 'removeProps' ? 'array' : field === 'changes' || field === 'value' || !field ? 'object' : 'string'
    if (error.keyword === 'additionalProperties') return at(path, 'object', 'Remove unsupported fields. An update cannot change an id.')
    if (item.op === 'update' && item.changes === undefined && item.removeProps === undefined && item.id !== undefined) {
      return at('/changes', 'object', 'Supply changes or a removeProps array.')
    }
    if (!path) return at('', 'object', 'Check the operation fields against the schema for this target.')
    return at(path, expected, `Supply a valid ${expected} for this field.`)
  }
}
