import { fieldAccepts } from '../../model/changeBlockType.ts'
import { stableText } from '../../model/stableText.ts'
import type { JsonValue, ModelNode, Props } from '../../model/types.ts'
import { defaultsOfNode, fieldsOfNode } from '../../packs/properties.ts'
import { lineage, paletteEntry } from '../../packs/resolve.ts'
import type { PackManifest, PropField } from '../../packs/types.ts'
import type { InventoryResource } from './resourceInventory.ts'
import type { ResourceFieldMapping, ResourceMapping } from './resourceMapping.ts'

export type MappingProblem =
  | { kind: 'unknownBlockType' | 'excludedBlockType'; resourceType: string; blockType: string }
  | { kind: 'unknownProperty' | 'invalidTranslation'; resourceType: string; blockType: string; attribute: string; property: string }
  | { kind: 'sensitiveAttribute'; resourceId: string; attribute: string; property?: string }
  | { kind: 'invalidAttribute'; resourceId: string; attribute: string; property: string }

type ResolvedField = ResourceFieldMapping & { property: PropField }
type ResolvedType = { block: string; fields: ResolvedField[]; defaults: Props }
type PropertyKey = { attribute: string; property: string }
type ObservedProperty = PropertyKey & { inventory?: JsonValue }

export type ResourcePropertyDifference = PropertyKey & (
  | { status: 'notStated' }
  | { status: 'different'; diagram?: JsonValue; inventory: JsonValue }
)

export const compareText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0)

const EXCLUDED_TYPES = new Set(['group', 'note', 'user', 'client', 'externalSystem'])

export function isInventoryBlockType(packs: readonly PackManifest[], type: string): boolean {
  return !EXCLUDED_TYPES.has(type) && !lineage(packs, type).some((entry) => EXCLUDED_TYPES.has(entry.type))
}

/** Resolves diagram references once per type, including inherited and pack properties. */
export function resolveResourceTypes(mapping: ResourceMapping, packs: readonly PackManifest[], problems: MappingProblem[]): Map<string, ResolvedType> {
  const types = new Map<string, ResolvedType>()
  for (const { resource: resourceType, block: blockType, fields } of mapping.resources.toSorted((a, b) => compareText(a.resource, b.resource))) {
    if (!paletteEntry(packs, blockType)) {
      problems.push({ kind: 'unknownBlockType', resourceType, blockType })
      continue
    }
    if (!isInventoryBlockType(packs, blockType)) {
      problems.push({ kind: 'excludedBlockType', resourceType, blockType })
      continue
    }
    const known = new Map(fieldsOfNode(packs, blockType).map((field) => [field.key, field]))
    const resolved: ResolvedField[] = []
    for (const field of (fields ?? []).toSorted((a, b) => compareText(a.to, b.to))) {
      const context = { resourceType, blockType, attribute: field.from, property: field.to }
      const property = known.get(field.to)
      if (property === undefined) problems.push({ kind: 'unknownProperty', ...context })
      else if (Object.values(field.values ?? {}).some((value) => !fieldAccepts(property, value))) problems.push({ kind: 'invalidTranslation', ...context })
      else resolved.push({ ...field, property })
    }
    types.set(resourceType, { block: blockType, fields: resolved, defaults: defaultsOfNode(packs, blockType) })
  }
  return types
}

/** Reads only allowed attributes. Sensitive values and values the property cannot take are omitted. */
export function observeProperties(resource: InventoryResource, fields: readonly ResolvedField[], problems: MappingProblem[]): ObservedProperty[] {
  const sensitive = new Set(resource.sensitive)
  const observed: ObservedProperty[] = []
  for (const { from: attribute, to: property, values, property: field } of fields) {
    const key = { attribute, property }
    if (sensitive.has(attribute)) continue
    const raw = resource.attributes && Object.hasOwn(resource.attributes, attribute) ? resource.attributes[attribute] : undefined
    if (raw === undefined) {
      observed.push(key)
      continue
    }
    const lookup = typeof raw === 'object' && raw !== null ? undefined : String(raw)
    const inventory = lookup !== undefined && values && Object.hasOwn(values, lookup) ? values[lookup]! : raw
    if (fieldAccepts(field, inventory)) observed.push({ ...key, inventory })
    else problems.push({ kind: 'invalidAttribute', resourceId: resource.id, ...key })
  }
  return observed
}

export function compareProperties(node: ModelNode, defaults: Props, observed: readonly ObservedProperty[]): ResourcePropertyDifference[] {
  const differences: ResourcePropertyDifference[] = []
  for (const { attribute, property, inventory } of observed) {
    if (inventory === undefined) {
      differences.push({ attribute, property, status: 'notStated' })
      continue
    }
    const diagram = Object.hasOwn(node.props, property) ? node.props[property] : Object.hasOwn(defaults, property) ? defaults[property] : undefined
    if (stableText(diagram) !== stableText(inventory)) {
      differences.push({ attribute, property, status: 'different', ...(diagram === undefined ? {} : { diagram }), inventory })
    }
  }
  return differences
}
