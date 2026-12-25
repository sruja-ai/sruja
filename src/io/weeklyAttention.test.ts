import { expect, it } from 'vitest'
import { weeklyAttention, weeklyCounts } from './weeklyAttention.ts'
import { stored } from '../testing/fixtures.ts'
import type { AttentionSystem } from './maintenance.ts'

it('opts in for a week, consumes one due summary across visits and stops without retaining content', () => {
  let value: string | null = null
  const timer = weeklyAttention({ getItem: () => value, setItem: (_, next) => { value = next }, removeItem: () => { value = null } })
  const week = 7 * 86400000
  expect(timer.take(week)).toBe(false)
  expect(timer.set(true, week)).toBe(true)
  expect(value).toBe(String(2 * week))
  expect(timer.take(2 * week - 1)).toBe(false)
  expect(timer.take(2 * week)).toBe(true)
  expect(timer.take(2 * week)).toBe(false)
  expect(timer.take(6 * week)).toBe(true)
  expect(timer.set(false, 6 * week)).toBe(true)
  expect(value).toBeNull()
  expect(timer.take(9 * week)).toBe(false)
  value = 'unknown'
  expect(timer.enabled()).toBe(false)
})

it('does not claim a reminder is saved when storage is unavailable', () => {
  const fail = () => { throw new Error('disabled') }
  const timer = weeklyAttention({ getItem: fail, setItem: fail, removeItem: fail })
  expect(timer.enabled()).toBe(false)
  expect(timer.set(true, 1)).toBe(false)
  expect(timer.take(1)).toBe(false)
})

it('counts a reason once per system, excluding the whole system when a child came from a team link', () => {
  const diagrams = [stored('home', 'Private', []), stored('child', 'Child', [], { parent: { diagramId: 'home', blockId: 'a' } })]
  const systems: AttentionSystem[] = [{ id: 'home', name: 'Private', owner: 'Team', reasons: diagrams.map(item => ({
    diagramId: item.id, diagramName: item.name, kind: 'never-reviewed',
  })) }]
  expect(weeklyCounts(diagrams, systems, () => false)).toEqual({ total: 1, counts: { 'never-reviewed': 1 } })
  expect(weeklyCounts(diagrams, systems, id => id === 'child')).toEqual({ total: 0, counts: {} })
})
