import { isRecord } from '../../model/guards.ts'
import type { JsonValue } from '../../model/types.ts'
import { isBoundedValue, itemsAt, MAX_ATTRIBUTE_NAME, MAX_VALUE_TEXT, objectAt, optionalTextAt, textAt, versionProblem } from './resourceFile.ts'
import type { ResourceFileResult } from './resourceFile.ts'

export const RESOURCE_MAPPING_FORMAT = 'sruja.resource-mapping/1'
export const MAX_RESOURCE_TYPES = 250
const MAX_FIELDS = 64
const MAX_TRANSLATIONS = 128

export type ResourceFieldMapping = {
  from: string
  to: string
  values?: Record<string, JsonValue>
}

export type ResourceTypeMapping = { resource: string; block: string; fields?: ResourceFieldMapping[] }

export type ResourceMapping = {
  schemaVersion: typeof RESOURCE_MAPPING_FORMAT
  id: string
  name: string
  version: string
  maintainer?: string
  description?: string
  resources: ResourceTypeMapping[]
}

/** Reads mapping data from JSON, returning every problem before a diagram's types are considered. */
export function parseResourceMapping(input: unknown): ResourceFileResult<ResourceMapping> {
  const problem = versionProblem(input, 'the mapping', RESOURCE_MAPPING_FORMAT)
  if (problem !== undefined) return { ok: false, errors: [problem] }
  const errors: string[] = []
  const mapping = objectAt(input, 'the mapping', ['schemaVersion', 'id', 'name', 'version', 'maintainer', 'description', 'resources'], errors)!
  if (textAt(mapping.id, 'id', 80, errors) && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(mapping.id)) errors.push('id: must use letters, numbers, dots, underscores or hyphens and start with a letter or number')
  textAt(mapping.name, 'name', 80, errors)
  if (textAt(mapping.version, 'version', 40, errors) && !/^[A-Za-z0-9][A-Za-z0-9.+_-]*$/.test(mapping.version)) errors.push('version: must use letters, numbers, dots, plus signs, underscores or hyphens and start with a letter or number')
  optionalTextAt(mapping.maintainer, 'maintainer', 80, errors)
  optionalTextAt(mapping.description, 'description', 400, errors)

  const seen = new Set<string>()
  itemsAt(mapping.resources, 'resources', MAX_RESOURCE_TYPES, errors).forEach((value, at) => {
    const where = `resources[${at}]`
    const entry = objectAt(value, where, ['resource', 'block', 'fields'], errors)
    if (!entry) return
    if (textAt(entry.resource, `${where}.resource`, MAX_ATTRIBUTE_NAME, errors)) {
      if (seen.has(entry.resource)) errors.push(`${where}.resource: is already mapped in this file`)
      seen.add(entry.resource)
    }
    textAt(entry.block, `${where}.block`, MAX_ATTRIBUTE_NAME, errors)
    if (entry.fields !== undefined) fieldProblems(entry.fields, `${where}.fields`, errors)
  })
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: input as ResourceMapping }
}

function fieldProblems(input: unknown, where: string, errors: string[]): void {
  const targets = new Set<string>()
  itemsAt(input, where, MAX_FIELDS, errors).forEach((value, at) => {
    const path = `${where}[${at}]`
    const field = objectAt(value, path, ['from', 'to', 'values'], errors)
    if (!field) return
    textAt(field.from, `${path}.from`, MAX_ATTRIBUTE_NAME, errors)
    if (textAt(field.to, `${path}.to`, MAX_ATTRIBUTE_NAME, errors)) {
      if (targets.has(field.to)) errors.push(`${path}.to: is already mapped for this resource type`)
      targets.add(field.to)
    }
    if (field.values !== undefined) translationProblems(field.values, `${path}.values`, errors)
  })
}

function translationProblems(input: unknown, path: string, errors: string[]): void {
  if (!isRecord(input)) {
    errors.push(`${path}: must be an object`)
    return
  }
  const keys = Object.keys(input)
  if (keys.length > MAX_TRANSLATIONS) {
    errors.push(`${path}: must have at most ${MAX_TRANSLATIONS} entries`)
    return
  }
  keys.forEach((key, at) => {
    if (key.length > MAX_VALUE_TEXT || !isBoundedValue(input[key])) errors.push(`${path}[${at}]: exceeds the translation value limits or is not JSON data`)
  })
}
