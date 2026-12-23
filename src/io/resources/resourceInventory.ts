import { isRecord } from '../../model/guards.ts'
import type { JsonValue } from '../../model/types.ts'
import { isResourceObservationTime, RESOURCE_ID_LIMIT, RESOURCE_NAME_LIMIT, RESOURCE_SCOPE_TEXT_LIMIT } from '../../model/resourceMatches.ts'
import { isBoundedValue, itemsAt, MAX_ATTRIBUTE_NAME, objectAt, textAt, versionProblem } from './resourceFile.ts'
import type { ResourceFileResult } from './resourceFile.ts'

export const RESOURCE_INVENTORY_FORMAT = 'sruja.resource-inventory/1'
export const MAX_INVENTORY_RESOURCES = 5000
const MAX_ATTRIBUTES = 128
export type InventoryResource = {
  id: string
  type: string
  name: string
  attributes?: Record<string, JsonValue>
  sensitive?: string[]
}

export type ResourceInventory = {
  schemaVersion: typeof RESOURCE_INVENTORY_FORMAT
  source: string
  environment: string
  observedAt: string
  revision?: string
  complete?: boolean
  resources: InventoryResource[]
}

/** Reads a snapshot from JSON. Diagnostics use field positions and never show attribute data. */
export function parseResourceInventory(input: unknown): ResourceFileResult<ResourceInventory> {
  const problem = versionProblem(input, 'the inventory', RESOURCE_INVENTORY_FORMAT)
  if (problem !== undefined) return { ok: false, errors: [problem] }
  const errors: string[] = []
  const inventory = objectAt(input, 'the inventory', ['schemaVersion', 'source', 'environment', 'observedAt', 'revision', 'complete', 'resources'], errors)!
  textAt(inventory.source, 'source', RESOURCE_SCOPE_TEXT_LIMIT, errors)
  textAt(inventory.environment, 'environment', RESOURCE_SCOPE_TEXT_LIMIT, errors)
  if (!isResourceObservationTime(inventory.observedAt)) {
    errors.push('observedAt: must be an ISO date-time with a time zone')
  }
  if (inventory.revision !== undefined) textAt(inventory.revision, 'revision', RESOURCE_SCOPE_TEXT_LIMIT, errors)
  if (inventory.complete !== undefined && typeof inventory.complete !== 'boolean') errors.push('complete: must be a boolean')
  const ids = new Set<string>()
  itemsAt(inventory.resources, 'resources', MAX_INVENTORY_RESOURCES, errors).forEach((resource, at) => resourceProblems(resource, at, ids, errors))
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: input as ResourceInventory }
}

function resourceProblems(input: unknown, at: number, ids: Set<string>, errors: string[]): void {
  const where = `resources[${at}]`
  const resource = objectAt(input, where, ['id', 'type', 'name', 'attributes', 'sensitive'], errors)
  if (!resource) return
  if (textAt(resource.id, `${where}.id`, RESOURCE_ID_LIMIT, errors)) {
    if (ids.has(resource.id)) errors.push(`${where}.id: is already used in this file`)
    ids.add(resource.id)
  }
  textAt(resource.type, `${where}.type`, MAX_ATTRIBUTE_NAME, errors)
  textAt(resource.name, `${where}.name`, RESOURCE_NAME_LIMIT, errors)
  if (resource.attributes !== undefined) attributeProblems(resource.attributes, `${where}.attributes`, errors)
  if (resource.sensitive !== undefined) {
    const path = `${where}.sensitive`
    itemsAt(resource.sensitive, path, MAX_ATTRIBUTES, errors).forEach((name, index) => textAt(name, `${path}[${index}]`, MAX_ATTRIBUTE_NAME, errors))
  }
}

function attributeProblems(input: unknown, path: string, errors: string[]): void {
  if (!isRecord(input)) {
    errors.push(`${path}: must be an object`)
    return
  }
  const keys = Object.keys(input)
  if (keys.length > MAX_ATTRIBUTES) {
    errors.push(`${path}: must have at most ${MAX_ATTRIBUTES} entries`)
    return
  }
  keys.forEach((key, at) => {
    textAt(key, `${path}[${at}] name`, MAX_ATTRIBUTE_NAME, errors)
    if (!isBoundedValue(input[key])) errors.push(`${path}[${at}]: exceeds the attribute value limits or is not JSON data`)
  })
}
