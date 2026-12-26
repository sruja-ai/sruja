import type { CapacityReserve } from './capacityReserve.ts'
import { sizingPlan } from './serviceSizing.ts'
import type { PortfolioSystem } from './portfolio.ts'

/** How the portfolio's services stand against the instance limit at one peak multiplier. */
export type TrafficScenario = { factor: number; known: number; unknown: number; aboveTarget: number; extra: number | null }

/**
 * For each peak multiplier asked for, how the portfolio's services stand against the instance limit:
 * `known` services with a knowable shortage, `unknown` services whose load or scenario cannot be
 * sized, `aboveTarget` of those needing more instances than they run, and `extra`, the instances
 * wanted in all or null when nothing is known or the total outgrows a safe integer. Every service
 * occurrence in every drawing counts once, and no identity leaves with the counts.
 */
export function trafficScenarios(systems: readonly PortfolioSystem[], limit: number, factors: readonly number[] = [1, 2, 3, 5, 10], reserve?: CapacityReserve): TrafficScenario[] {
  return factors.map(factor => {
    let known = 0
    let unknown = 0
    let aboveTarget = 0
    let extra = 0
    let overflow = false
    for (const system of systems) {
      for (const drawing of system.drawings) {
        for (const plan of sizingPlan(drawing, factor, limit, reserve)) {
          if (plan.extra === undefined) { unknown++; continue }
          known++
          if (plan.extra > 0) aboveTarget++
          // Each shortage is a safe integer on its own; the total can still outgrow one.
          if (!overflow) {
            extra += plan.extra
            overflow = !Number.isSafeInteger(extra)
          }
        }
      }
    }
    return { factor, known, unknown, aboveTarget, extra: known === 0 || overflow ? null : extra }
  })
}
