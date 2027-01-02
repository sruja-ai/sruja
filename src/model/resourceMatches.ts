import { isRecord } from './guards.ts'
import { parseIsoDate } from './isoDate.ts'
import type { Model, ResourceMatch } from './types.ts'

export const RESOURCE_MATCH_LIMIT = 5000
export const RESOURCE_SCOPE_TEXT_LIMIT = 256
export const RESOURCE_ID_LIMIT = 1024
export const RESOURCE_NAME_LIMIT = 512
export const RESOURCE_OBSERVED_AT_LIMIT = 64
/** The most the fields this version does not know may take in one entry, written as the indented JSON of a diagram file. */
export const RESOURCE_EXTRA_LIMIT = 1000
const KNOWN_FIELDS: ReadonlySet<string> = new Set<keyof ResourceMatch>(['source', 'environment', 'resourceId', 'block', 'name', 'observedAt', 'revision'])
const TIMESTAMP_ZONE = /T.*(?:Z|[+-]\d\d:?\d\d)$/

type ResourceMatchIdentity = Pick<ResourceMatch, 'source' | 'environment' | 'resourceId'>
export type ResourceMatchConflict = ResourceMatchIdentity & { blocks: string[] }
export type ResourceMatchIssues = { warnings: string[]; conflicts: ResourceMatchConflict[] }
type ReadResourceMatches = ResourceMatchIssues & { matches: ResourceMatch[] }

export function isResourceObservationTime(value: unknown): value is string {
  return typeof value === 'string' && value.length <= RESOURCE_OBSERVED_AT_LIMIT && TIMESTAMP_ZONE.test(value) && parseIsoDate(value) !== null
}

function identityKey({ source, environment, resourceId }: ResourceMatchIdentity): string {
  return JSON.stringify([source, environment, resourceId])
}

function checkedText(value: unknown, limit: number, warn: (problem: string) => void): string | undefined {
  if (typeof value !== 'string' || value.trim() === '') warn('must be non-blank text')
  else if (value.length > limit) warn(`must be at most ${limit} characters`)
  else return value
}

/** Whether these fields are small enough to keep. Values nested too deep to be written are not. */
function areFieldsSmall(fields: [string, unknown][]): boolean {
  try {
    // Every JSON container costs at least two characters. Stop before a deeply
    // nested value makes the runtime build indentation or exhaust its stack.
    let containers = 0
    return fields.length === 0 || JSON.stringify(fields, (_key, value: unknown) => {
      if (value !== null && typeof value === 'object' && ++containers * 2 > RESOURCE_EXTRA_LIMIT) {
        throw new RangeError('Too many nested resource fields')
      }
      return value
    }, 2).length <= RESOURCE_EXTRA_LIMIT
  } catch {
    return false
  }
}

type ReadEntry = { identity: ResourceMatchIdentity; block?: string; match?: ResourceMatch }

function readEntry(raw: unknown, warn: (problem: string) => void): ReadEntry | undefined {
  if (!isRecord(raw)) {
    warn(': must be an object')
    return
  }
  // Copy only own fields, and never retain the fields that carry inventory attributes.
  const { attributes: _attributes, sensitive: _sensitive, ...entry } = { ...raw }
  const text = (key: keyof ResourceMatch, limit: number) => checkedText(entry[key], limit, (problem) => warn(`.${key}: ${problem}`))
  const source = text('source', RESOURCE_SCOPE_TEXT_LIMIT)
  const environment = text('environment', RESOURCE_SCOPE_TEXT_LIMIT)
  const resourceId = text('resourceId', RESOURCE_ID_LIMIT)
  if (source === undefined || environment === undefined || resourceId === undefined) return
  const identity = { source, environment, resourceId }

  const block = text('block', RESOURCE_ID_LIMIT)
  const name = text('name', RESOURCE_NAME_LIMIT)
  const revision = entry.revision === undefined ? undefined : text('revision', RESOURCE_SCOPE_TEXT_LIMIT)
  const observedAt = entry.observedAt
  if (!isResourceObservationTime(observedAt)) {
    warn(`.observedAt: must be an ISO date-time with a time zone, at most ${RESOURCE_OBSERVED_AT_LIMIT} characters`)
    return { identity, block }
  }
  if (block === undefined || name === undefined || (entry.revision !== undefined && revision === undefined)) return { identity, block }
  if (Object.hasOwn(raw, 'attributes') || Object.hasOwn(raw, 'sensitive')) warn(': inventory attributes and sensitive keys are left out')
  const isExtraKept = areFieldsSmall(Object.entries(entry).filter(([key]) => !KNOWN_FIELDS.has(key)))
  if (!isExtraKept) warn(`: fields this version does not know take more than ${RESOURCE_EXTRA_LIMIT} characters and are left out`)
  const match: ResourceMatch = { ...(isExtraKept ? entry : {}), ...identity, block, name, observedAt, ...(revision === undefined ? {} : { revision }) }
  return { identity, block, match }
}

/** Reads the saved list. Conflicts retain only their identities and candidate block IDs for comparison. */
export function readResourceMatches(raw: unknown): ReadResourceMatches {
  const result: ReadResourceMatches = { matches: [], conflicts: [], warnings: [] }
  if (raw === undefined) return result
  if (!Array.isArray(raw)) {
    result.warnings.push('resourceMatches: must be a list, so it is left out')
    return result
  }
  // Reading only the first entries could accept a confirmation whose duplicate was beyond the limit.
  if (raw.length > RESOURCE_MATCH_LIMIT) {
    result.warnings.push(`resourceMatches: must have at most ${RESOURCE_MATCH_LIMIT} entries, so it is left out`)
    return result
  }

  const groups = new Map<string, { at: number; entry: ReadEntry }[]>()
  raw.forEach((value: unknown, at) => {
    const problems: string[] = []
    const entry = readEntry(value, (problem) => problems.push(problem))
    for (const problem of problems) {
      const omitted = entry?.match === undefined ? ', so the entry is left out' : ''
      result.warnings.push(`resourceMatches[${at}]${problem}${omitted}`)
    }
    if (entry === undefined) return
    const key = identityKey(entry.identity)
    const group = groups.get(key)
    if (group) group.push({ at, entry })
    else groups.set(key, [{ at, entry }])
  })

  for (const group of groups.values()) {
    const first = group[0]!
    if (group.length > 1) {
      result.conflicts.push({ ...first.entry.identity, blocks: [...new Set(group.flatMap(({ entry }) => entry.block === undefined ? [] : [entry.block]))] })
      result.warnings.push(`resourceMatches[${first.at}]: conflicting confirmations for the same source, environment and resource ID, so all ${group.length} are left out`)
    } else if (first.entry.match !== undefined) result.matches.push(first.entry.match)
  }
  return result
}

/** Applies the same checks when a diagram is opened directly from browser storage. */
export function withReadableResourceMatches(model: Model, warnings: string[] = []): Model {
  if (model.resourceMatches === undefined) return model
  const { matches, warnings: issues } = readResourceMatches(model.resourceMatches)
  if (issues.length === 0) return model
  warnings.push(...issues)
  return withResourceMatches(model, matches)
}

function withResourceMatches(model: Model, matches: ResourceMatch[]): Model {
  if (matches.length > 0) return { ...model, resourceMatches: matches }
  const { resourceMatches: _matches, ...rest } = model
  return rest
}

/** Confirms a resource as an existing block. An invalid or unchanged confirmation returns the same model. */
export function confirmResourceMatch(model: Model, confirmation: ResourceMatch): Model {
  return confirmResourceMatches(model, [confirmation])
}

/** Confirms a batch together. An invalid entry or a batch over the limit leaves the diagram as it was. */
export function confirmResourceMatches(model: Model, confirmations: readonly ResourceMatch[]): Model {
  if (confirmations.length === 0) return model
  const { matches } = readResourceMatches(model.resourceMatches)
  const byIdentity = new Map(matches.map((match) => [identityKey(match), match]))
  const blocks = new Set(model.nodes.map(({ id }) => id))
  let changed = false
  for (const { source, environment, resourceId, block, name, observedAt, revision } of confirmations) {
    const fields = { source, environment, resourceId, block, name, observedAt, ...(revision === undefined ? {} : { revision }) }
    const entry = readEntry(fields, () => {})?.match
    if (entry === undefined || !blocks.has(block)) return model
    const key = identityKey(entry)
    const previous = byIdentity.get(key)
    if (previous?.block === block && previous.name === name && previous.observedAt === observedAt && previous.revision === revision) continue
    if (previous === undefined && byIdentity.size >= RESOURCE_MATCH_LIMIT) return model
    const { revision: _revision, ...kept } = previous ?? {}
    byIdentity.set(key, { ...kept, ...entry })
    changed = true
  }
  return changed ? withResourceMatches(model, [...byIdentity.values()]) : model
}

/** Forgets one confirmation by scoped resource ID. An absent identity returns the same model. */
export function forgetResourceMatch(model: Model, identity: ResourceMatchIdentity): Model {
  const key = identityKey(identity)
  const { matches } = readResourceMatches(model.resourceMatches)
  const kept = matches.filter((match) => identityKey(match) !== key)
  return kept.length === matches.length ? model : withResourceMatches(model, kept)
}
