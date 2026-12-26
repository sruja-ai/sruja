import { isRecord } from '../model/guards.ts'

export type CapacityReserve = { headroomPercent: number; unavailablePerService: number }

export const noReserve: CapacityReserve = { headroomPercent: 0, unavailablePerService: 0 }

export function validReserve(value: unknown): value is CapacityReserve {
  if (!isRecord(value)) return false
  const { headroomPercent, unavailablePerService } = value
  return typeof headroomPercent === 'number' && Number.isInteger(headroomPercent) && headroomPercent >= 0 && headroomPercent < 100 &&
    typeof unavailablePerService === 'number' && Number.isSafeInteger(unavailablePerService) && unavailablePerService >= 0
}

export function reserveLabel({ headroomPercent, unavailablePerService }: CapacityReserve) {
  return headroomPercent + '% headroom · ' + unavailablePerService + (unavailablePerService === 1 ? ' instance' : ' instances') + ' unavailable per active service'
}
