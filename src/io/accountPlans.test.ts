import { describe, expect, it } from 'vitest'
import { advancePlan } from './accountPlans.ts'
import type { PlanBundle } from './planBundle.ts'
import type { PlanSnapshot } from './targetHistory.ts'
import { emptyModel } from '../model/defaults.ts'

function entry(id: string, target = 'first'): PlanSnapshot {
  return { id, at: 100, current: 'current', target, items: [] }
}

function plan(...history: PlanSnapshot[]): PlanBundle {
  const drawing = { name: 'Drawing', model: emptyModel() }
  return { current: drawing, target: drawing, history }
}

describe('updating an account plan from the original local comparison', () => {
  const original = entry('one')
  const local = entry('two')
  const phone = entry('mobile')
  const revised = entry('three', 'revised')

  it('preserves intervening progress on earlier diagram revisions', () => {
    const updated = advancePlan(plan(revised, original), plan(phone, original))
    expect(updated.history).toEqual([revised, phone, original])
    expect(advancePlan(plan(local, original), plan(original)).history).toEqual([local, original])
  })

  it('refuses unrelated, repeated or competing uploads', () => {
    expect(() => advancePlan(plan(revised, original), plan(phone, entry('middle', 'other'), original))).toThrow()
    expect(() => advancePlan(plan(local), plan(original))).toThrow()
    expect(() => advancePlan(plan(original), plan(phone, original))).toThrow()
    expect(() => advancePlan(plan(local, original), plan(phone, original))).toThrow()
    expect(() => advancePlan(plan(revised, local, original), plan(phone, original))).toThrow()
    expect(() => advancePlan(plan(revised, original), plan(entry('four', 'different'), original))).toThrow()
  })
})
