import { readResourceMatches } from '../../model/resourceMatches.ts'
import type { ResourceMatchConflict, ResourceMatchIssues } from '../../model/resourceMatches.ts'
import type { Model } from '../../model/types.ts'
import type { PackManifest } from '../../packs/types.ts'
import { DEFAULT_MAX_AGE_DAYS, matchResources, TooManyCandidates } from './matchResources.ts'
import type { ResourceMatches } from './matchResources.ts'
import { mappingProblemLine } from './resourceMatchLines.ts'
import type { ResourceInventory } from './resourceInventory.ts'
import type { ResourceMapping } from './resourceMapping.ts'

export const resourceMappingSummary = ({ id, name, version }: ResourceMapping) => ({ id, name, version })

export function resourceInventorySummary({ source, environment, observedAt, revision, complete }: ResourceInventory) {
  return { source, environment, observedAt, ...(revision === undefined ? {} : { revision }), complete: complete === true }
}

const MAX_REPORT_TEXT = 20_000_000
export const RESOURCE_REPORT_SIZE_GUIDANCE = 'Compare fewer resources or map fewer attributes.'

/** Bounds repeated values in a report before it is rendered or expanded by JSON escaping. */
export function resourceReportFits(data: unknown): boolean {
  let remaining = MAX_REPORT_TEXT
  function visit(value: unknown): boolean {
    if (typeof value === 'string') return (remaining -= value.length) >= 0
    if (Array.isArray(value)) return value.every(visit)
    if (value === null || typeof value !== 'object') return true
    for (const key in value) {
      if (Object.hasOwn(value, key) && ((remaining -= key.length) < 0 || !visit((value as Record<string, unknown>)[key]))) return false
    }
    return true
  }
  return visit(data)
}

/** Returns the shared browser and CLI report, or the mapping diagnostics that prevent comparison. */
export function compareResourceInventory({
  model, packs, mapping, inventory, now = Date.now(), maxAgeDays = DEFAULT_MAX_AGE_DAYS,
  savedIssues, fileConflicts = [],
}: {
  model: Model
  packs: readonly PackManifest[]
  mapping: ResourceMapping
  inventory: ResourceInventory
  now?: number
  maxAgeDays?: number
  savedIssues?: ResourceMatchIssues
  /** Conflicting confirmations already reported when the file was opened. They repeat no warning here. */
  fileConflicts?: readonly ResourceMatchConflict[]
}) {
  const { matches: bindings, conflicts, warnings } = readResourceMatches(model.resourceMatches)
  let matches: ResourceMatches
  try {
    matches = matchResources({ model, packs, mapping, inventory, bindings, conflicts: [...(savedIssues?.conflicts ?? conflicts), ...fileConflicts], now, maxAgeDays })
  } catch (error) {
    if (error instanceof TooManyCandidates) return { kind: 'oversized' } as const
    throw error
  }
  const { mappingProblems } = matches
  if (mappingProblems.some(({ kind }) => kind !== 'sensitiveAttribute' && kind !== 'invalidAttribute')) {
    const diagnostics = mappingProblems.filter((problem) => problem.kind !== 'sensitiveAttribute' || problem.property !== undefined)
    if (!resourceReportFits(diagnostics)) return { kind: 'oversized' } as const
    return { kind: 'mapping', errors: diagnostics.map(mappingProblemLine) } as const
  }
  const reportedWarnings = savedIssues?.warnings ?? warnings
  return { kind: 'report', report: {
    mapping: resourceMappingSummary(mapping), inventory: resourceInventorySummary(inventory), ...matches,
    ...(savedIssues === undefined && warnings.length === 0 ? {} : { warnings: reportedWarnings }),
  } } as const
}

export type ResourceComparisonReport = Extract<ReturnType<typeof compareResourceInventory>, { kind: 'report' }>['report']
