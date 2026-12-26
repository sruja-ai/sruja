import { Ajv2020 } from 'ajv/dist/2020.js'
import { isRecord } from '../../../src/model/guards.ts'
import { MAX_OPERATIONS } from '../limits.ts'
import { BLOCK_FIELDS, CONNECTION_FIELDS, PATCH_VERSION } from '../proposal.ts'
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

export function patchRepair(patch: Record<string, unknown>): Repair | undefined {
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
