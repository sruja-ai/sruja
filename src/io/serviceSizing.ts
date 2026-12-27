import { noReserve, validReserve, type CapacityReserve } from './capacityReserve.ts'
import type { PortfolioDrawing } from './portfolio.ts'

const LARGEST_SAFE_INTEGER = BigInt(Number.MAX_SAFE_INTEGER)

/** Returns the exact decimal a non-negative number prints as: its digits and the power of ten that scales them, so value === digits * 10 ** exponent. */
function decimalOf(value: number) {
  const [significand = '0', power] = value.toString().split('e')
  const [whole = '', fraction = ''] = significand.split('.')
  return { digits: BigInt(whole + fraction), exponent: (power ? Number(power) : 0) - fraction.length }
}

/**
 * Returns the demand of one service at a multiplier and the instances that carry it at a target, or undefined when either
 * is too large to state. Both come from the exact decimals the inputs print as, because binary floats make 0.1 × 3 ÷ 0.1 come to 4.
 */
function sizeService(peak: number, factor: number, limit: number, reserve: CapacityReserve) {
  const demand = decimalOf(peak), times = decimalOf(factor), target = decimalOf(limit)
  const product = demand.digits * times.digits, places = demand.exponent + times.exponent
  const shift = places - target.exponent
  const above = shift < 0 ? product : product * 10n ** BigInt(shift)
  const below = shift > 0 ? target.digits : target.digits * 10n ** BigInt(-shift)
  // Apply headroom before rounding. Zero traffic requires no standby capacity in this model.
  const usable = below * BigInt(100 - reserve.headroomPercent)
  const required = product === 0n ? 0n : (above * 100n + usable - 1n) / usable + BigInt(reserve.unavailablePerService)
  const load = Number(product.toString() + 'e' + places)
  return required <= LARGEST_SAFE_INTEGER && Number.isFinite(load) ? { demand: load, required: Number(required) } : undefined
}

export function sizingPlan(drawing: PortfolioDrawing, factor: number, limit: number, reserve: CapacityReserve = noReserve) {
  const validScenario = validReserve(reserve) && Number.isFinite(factor) && factor > 0 && Number.isFinite(limit) && limit > 0
  return drawing.services.map(service => {
    const { peak, instances, target = limit } = service
    const info = service.target === undefined ? { name: service.name } : { name: service.name, target }
    if (!validScenario || !Number.isFinite(target) || target <= 0 || peak === undefined || instances === undefined) return { ...info, extra: undefined }
    const sized = sizeService(peak, factor, target, reserve)
    if (!sized) return { ...info, extra: undefined }
    return { ...info, demand: sized.demand, instances, extra: Math.max(0, sized.required - instances) }
  })
}
