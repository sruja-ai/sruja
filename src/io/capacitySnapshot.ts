import { noReserve, validReserve } from './capacityReserve.ts'
import { isRecord } from '../model/guards.ts'

export type CapacitySnapshot = { assumptions: string; extra: number | null; unknown: number }

const positive = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value > 0

/** Compare the same mix of services at the same demand multiplier and effective throughput targets. */
export function capacitySnapshot(scenario: unknown, diagrams: unknown[]): CapacitySnapshot | undefined {
  if (!isRecord(scenario) || !positive(scenario.peakMultiplier) || !positive(scenario.assumedRequestsPerSecondPerInstance)) return
  const reserve = scenario.reserve === undefined ? noReserve : scenario.reserve
  if (!validReserve(reserve)) return
  const services: string[] = []
  let extra = 0
  let unknown = 0
  for (const drawing of diagrams) {
    if (!isRecord(drawing) || typeof drawing.name !== 'string' || !Array.isArray(drawing.plan)) return
    for (const service of drawing.plan) {
      if (!isRecord(service) || typeof service.name !== 'string') return
      const target = service.target === undefined ? scenario.assumedRequestsPerSecondPerInstance : service.target
      if (!positive(target)) return
      services.push(JSON.stringify([drawing.name, service.name, target]))
      if (service.extra === undefined || service.extra === null) unknown++
      else if (typeof service.extra === 'number' && Number.isSafeInteger(service.extra) && service.extra >= 0) extra += service.extra
      else return
    }
  }
  if (!services.length) return
  return {
    assumptions: JSON.stringify([scenario.peakMultiplier, reserve.headroomPercent, reserve.unavailablePerService, services.sort()]),
    extra: unknown === services.length || !Number.isSafeInteger(extra) ? null : extra,
    unknown,
  }
}

export function compareCapacity(before?: CapacitySnapshot, after?: CapacitySnapshot): string[] {
  if (!before && !after) return []
  if (!before || !after) return ['Capacity comparison unavailable for one scan.']
  if (before.assumptions !== after.assumptions) return ['Peak multiplier, capacity reserve, service targets or service inventory changed. Capacity totals are not comparable.']
  if (before.unknown !== after.unknown) return [`Unknown service loads · ${before.unknown} → ${after.unknown}. Check coverage before comparing capacity.`]
  if (before.extra === after.extra) return []
  if (after.unknown) return ['Estimated capacity changed with some service loads unknown. Check individual services.']
  return [`Extra instances at the selected peak · ${before.extra ?? 'unknown'} → ${after.extra ?? 'unknown'}`]
}
