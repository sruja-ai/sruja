import type { Model, ModelNode, ResourceMatch } from '../../model/types.ts'
import { isStandIn } from '../../model/standIn.ts'
import type { PackManifest } from '../../packs/types.ts'
import { normalizeResourceName } from '../deployed/resourceName.ts'
import { parseIsoDate } from '../../model/isoDate.ts'
import type { ResourceMatchConflict } from '../../model/resourceMatches.ts'
import type { InventoryResource, ResourceInventory } from './resourceInventory.ts'
import type { ResourceMapping } from './resourceMapping.ts'
import { compareProperties, compareText, isInventoryBlockType, observeProperties, resolveResourceTypes } from './resourceProperties.ts'
import type { MappingProblem, ResourcePropertyDifference } from './resourceProperties.ts'

export const DEFAULT_MAX_AGE_DAYS = 30
const DAY_MS = 86_400_000

type ResourceRef = Pick<InventoryResource, 'id' | 'type' | 'name'>
type BlockRef = Pick<ModelNode, 'id' | 'type' | 'name'>
type ResourcePair = { resource: ResourceRef; block: BlockRef; properties: ResourcePropertyDifference[] }
type Unobserved = { block: BlockRef; resourceId?: string }
type BindingProblem = {
  resourceId: string
  blocks: string[]
  kind: 'missingBlock' | 'wrongBlockType' | 'excludedBlock' | 'conflictingBindings'
}
type ResourceFreshness = { status: 'current' | 'old' | 'olderThanConfirmed'; maxAgeDays: number; confirmedObservedAt?: string }

export type ResourceMatches = {
  matched: (ResourcePair & { nameChange?: { from: string; to: string } })[]
  proposed: ResourcePair[]
  ambiguous: { resources: ResourceRef[]; candidates: BlockRef[] }[]
  notInDiagram: ResourceRef[]
  absent: Unobserved[]
  unknown: Unobserved[]
  unmappedTypes: { type: string; count: number }[]
  mappingProblems: MappingProblem[]
  bindingProblems: BindingProblem[]
  freshness: ResourceFreshness
}

type MatchInput = {
  model: Model
  packs: readonly PackManifest[]
  mapping: ResourceMapping
  inventory: ResourceInventory
  bindings: readonly ResourceMatch[]
  conflicts?: readonly ResourceMatchConflict[]
  now: number
  maxAgeDays: number
}

type Pending = {
  resource: ResourceRef
  type: string
  differences: (node: ModelNode) => ResourcePropertyDifference[]
}

type MissingBinding = { binding: ResourceMatch; block: ModelNode }

const ref = ({ id, type, name }: BlockRef): BlockRef => ({ id, type, name })
const byId = (a: { id: string }, b: { id: string }): number => compareText(a.id, b.id)

function groupBy<T>(items: readonly T[], keyOf: (item: T) => string): Map<string, T[]> {
  const groups = new Map<string, T[]>()
  for (const item of items) {
    const key = keyOf(item)
    const group = groups.get(key)
    if (group) group.push(item)
    else groups.set(key, [item])
  }
  return groups
}

/** Compares one scoped inventory with a diagram. Only a recorded binding confirms a match. Throws `TooManyCandidates` when no report could hold the result. */
export function matchResources({ model, packs, mapping, inventory, bindings, conflicts = [], now, maxAgeDays }: MatchInput): ResourceMatches {
  const inScope = ({ source, environment }: Pick<ResourceMatch, 'source' | 'environment'>) =>
    source === inventory.source && environment === inventory.environment
  const grouped = groupBy(bindings.filter(inScope), (binding) => binding.resourceId)
  const conflictsById = new Map(conflicts.filter(inScope).map(({ resourceId, blocks }) => [resourceId, blocks]))
  for (const [resourceId, group] of grouped) {
    if (group.length > 1 || conflictsById.has(resourceId)) {
      conflictsById.set(resourceId, [...(conflictsById.get(resourceId) ?? []), ...group.map(({ block }) => block)])
      grouped.delete(resourceId)
    }
  }
  const scoped = [...grouped.values()].flat()
  const result: ResourceMatches = {
    matched: [], proposed: [], ambiguous: [], notInDiagram: [], absent: [], unknown: [],
    unmappedTypes: [], mappingProblems: [], freshness: freshnessOf(inventory, scoped, now, maxAgeDays),
    bindingProblems: [...conflictsById].map(([resourceId, blocks]) => ({
      kind: 'conflictingBindings', resourceId, blocks: [...new Set(blocks)].sort(compareText),
    })),
  }
  const active = model.blocks?.length ? [...packs.filter((pack) => pack.id !== 'custom'), {
    id: 'custom', name: 'Custom blocks', version: '1.0.0', description: '', palette: model.blocks, rules: [],
  }] : packs
  const types = resolveResourceTypes(mapping, active, result.mappingProblems)
  const mappedTypes = new Map(mapping.resources.map((entry) => [entry.resource, entry]))
  const resources = new Map(inventory.resources.toSorted(byId).map((resource) => [resource.id, resource]))
  const nodes = new Map(model.nodes.toSorted(byId).map((node) => [node.id, node]))
  const eligible = new Map([...nodes].filter(([, node]) => isInventoryBlockType(active, node.type) && !isStandIn(node)))
  const reserved = new Set([...scoped.map(({ block }) => block), ...[...conflictsById.values()].flat()])
  const unobserved = inventory.complete === true ? result.absent : result.unknown
  const { confirmed, missing } = readBindings(scoped, nodes, eligible, resources, types, result.bindingProblems)
  for (const { binding, block } of missing) unobserved.push({ resourceId: binding.resourceId, block: ref(block) })
  const unmapped = new Map<string, number>()
  const pending: Pending[] = []

  for (const resource of resources.values()) {
    const mapped = mappedTypes.get(resource.type)
    if (!mapped) unmapped.set(resource.type, (unmapped.get(resource.type) ?? 0) + 1)
    const sensitive = new Set(resource.sensitive)
    const mappedSensitive = new Set<string>()
    for (const { from, to } of (mapped?.fields ?? []).toSorted((a, b) => compareText(a.to, b.to))) {
      if (sensitive.has(from)) {
        mappedSensitive.add(from)
        result.mappingProblems.push({ kind: 'sensitiveAttribute', resourceId: resource.id, attribute: from, property: to })
      }
    }
    for (const attribute of [...sensitive].sort(compareText)) {
      if (!mappedSensitive.has(attribute)) result.mappingProblems.push({ kind: 'sensitiveAttribute', resourceId: resource.id, attribute })
    }
    const type = types.get(resource.type)
    if (!type) continue
    const observed = observeProperties(resource, type.fields, result.mappingProblems)
    const differences = (node: ModelNode) => compareProperties(node, type.defaults, observed)
    const binding = confirmed.get(resource.id)
    if (binding) {
      const block = eligible.get(binding.block)!
      const nameChange = binding.name === resource.name ? {} : { nameChange: { from: binding.name, to: resource.name } }
      result.matched.push({ resource: ref(resource), block: ref(block), properties: differences(block), ...nameChange })
    } else if (!grouped.has(resource.id) && !conflictsById.has(resource.id)) pending.push({ resource: ref(resource), type: type.block, differences })
  }

  const offeredTypes = new Set([...types.values()].map((type) => type.block))
  const blocks = [...eligible.values()].filter((node) => offeredTypes.has(node.type))
  const considered = addSuggestions(pending, blocks, reserved, missing, result)
  for (const block of blocks) {
    if (!reserved.has(block.id) && !considered.has(block.id)) unobserved.push({ block: ref(block) })
  }
  result.unmappedTypes = [...unmapped].toSorted(([a], [b]) => compareText(a, b)).map(([type, count]) => ({ type, count }))
  result.bindingProblems.sort((a, b) => compareText(a.resourceId, b.resourceId))
  return result
}

function readBindings(
  bindings: readonly ResourceMatch[], nodes: ReadonlyMap<string, ModelNode>, eligible: ReadonlyMap<string, ModelNode>,
  resources: ReadonlyMap<string, InventoryResource>, types: ReadonlyMap<string, { block: string }>, problems: BindingProblem[],
) {
  const confirmed = new Map<string, ResourceMatch>()
  const missing: MissingBinding[] = []
  for (const binding of bindings.toSorted((a, b) => compareText(a.resourceId, b.resourceId))) {
    const { resourceId } = binding
    const resource = resources.get(resourceId)
    const block = eligible.get(binding.block)
    if (!block) {
      problems.push({ kind: nodes.has(binding.block) ? 'excludedBlock' : 'missingBlock', resourceId, blocks: [binding.block] })
    } else if (!resource) missing.push({ binding, block })
    else if (block.type !== types.get(resource.type)?.block) {
      problems.push({ kind: 'wrongBlockType', resourceId, blocks: [block.id] })
    } else confirmed.set(resourceId, binding)
  }
  return { confirmed, missing }
}

const normalizedName = (name: string): string => /\P{ASCII}/u.test(name)
  ? name.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, '')
  : normalizeResourceName(name)
const nameKey = (name: string): string => normalizedName(name) || name
const typeAndName = (type: string, name: string): string => JSON.stringify([type, nameKey(name)])

type ComparableName = { key: string; text: string }
const comparableName = (name: string): ComparableName => ({ key: nameKey(name), text: normalizedName(name) })

/** Whether two names are the same, or one adds something to the end of the other. */
function similarName(a: ComparableName, b: ComparableName): boolean {
  return a.key === b.key || (Math.min(a.text.length, b.text.length) >= 3 && (a.text.startsWith(b.text) || b.text.startsWith(a.text)))
}

/** More candidates than any report can hold. Names shared by many blocks and resources multiply, so this stops before memory runs out. */
const MAX_CANDIDATES = 1_000_000

/** Thrown when a comparison has more candidate blocks to choose from than a report can hold. */
export class TooManyCandidates extends Error {}

function addSuggestions(
  pending: readonly Pending[], blocks: readonly ModelNode[], reserved: ReadonlySet<string>,
  missing: readonly MissingBinding[], result: ResourceMatches,
): Set<string> {
  const byName = groupBy(blocks, (block) => typeAndName(block.type, block.name))
  const missingByType = groupBy(missing.map(({ binding, block }) => ({ block, names: [comparableName(binding.name), comparableName(block.name)] })), ({ block }) => block.type)
  const considered = new Set<string>()
  let candidates = 0
  // Resources in a group have the same comparable name, so they share one list of candidates.
  for (const [key, group] of groupBy(pending, ({ type, resource }) => typeAndName(type, resource.name))) {
    const [{ resource, type, differences }] = group as [Pending]
    const name = comparableName(resource.name)
    // A resource can be a split of one that is confirmed but gone, whose name it extends or shortens.
    const splits = (missingByType.get(type) ?? []).filter(({ names }) => names.some((other) => similarName(name, other)))
    const exact = byName.get(key) ?? []
    const choices = splits.length === 0 ? exact : [...new Map([...exact, ...splits.map(({ block }) => block)].map((block) => [block.id, block])).values()].sort(byId)
    candidates += choices.length
    if (candidates > MAX_CANDIDATES) throw new TooManyCandidates()
    for (const block of choices) considered.add(block.id)
    const [first] = choices
    if (!first) result.notInDiagram.push(...group.map((item) => item.resource))
    else if (choices.length === 1 && group.length === 1 && !reserved.has(first.id)) result.proposed.push({ resource, block: ref(first), properties: differences(first) })
    else result.ambiguous.push({ resources: group.map((item) => item.resource), candidates: choices.map(ref) })
  }
  return considered
}

function freshnessOf(inventory: ResourceInventory, bindings: readonly ResourceMatch[], now: number, maxAgeDays: number): ResourceFreshness {
  const observed = parseIsoDate(inventory.observedAt) ?? now
  let latest = observed
  let confirmedObservedAt: string | undefined
  for (const binding of bindings) {
    const at = parseIsoDate(binding.observedAt)
    if (at !== null && (at > latest || (at === latest && confirmedObservedAt !== undefined && binding.observedAt < confirmedObservedAt))) {
      latest = at
      confirmedObservedAt = binding.observedAt
    }
  }
  if (confirmedObservedAt !== undefined) return { status: 'olderThanConfirmed', confirmedObservedAt, maxAgeDays }
  return { status: now - observed > maxAgeDays * DAY_MS ? 'old' : 'current', maxAgeDays }
}
