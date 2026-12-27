import { describe, expect, it } from 'vitest'
import type { OpenTask } from './openTasks.ts'
import type { PortfolioSystem } from './portfolio.ts'
import { taskWorkload } from './taskWorkload.ts'

// A midday stamp, so the calendar day of `at` is the same in every time zone the tests run in.
const NOON = new Date(2026, 5, 15, 12, 0).getTime()
const task = (owner: string, due: string): OpenTask => ({ owner, due, version: 1 })
const system = (id: string, tasks?: OpenTask[] | null): PortfolioSystem =>
  ({ id, name: id, owner: 'Ops', drawings: [], incomplete: false, tasks })
const ownerRow = (workload: ReturnType<typeof taskWorkload>, owner: string) =>
  workload.owners.find(row => row.owner === owner)

describe('taskWorkload', () => {
  it('counts the day before `at` as overdue, the day of `at` as due today and a later day as neither', () => {
    const workload = taskWorkload([
      system('a', [task('Ana', '2026-06-14'), task('Ana', '2026-06-15'), task('Ana', '2026-06-16')]),
    ], NOON)
    expect(ownerRow(workload, 'Ana')).toEqual({ owner: 'Ana', open: 3, overdue: 1, dueToday: 1, systems: 1, earliest: '2026-06-14' })
  })

  it('merges one owner across systems after trimming the label, and counts each system once', () => {
    const workload = taskWorkload([
      system('a', [task(' Ana ', '2026-06-16'), task('Ana', '2026-06-14')]),
      system('b', [task('Ana', '2026-06-15')]),
      system('c', [task('Ben', '2026-06-16')]),
    ], NOON)
    expect(ownerRow(workload, 'Ana')).toEqual({ owner: 'Ana', open: 3, overdue: 1, dueToday: 1, systems: 2, earliest: '2026-06-14' })
    expect(ownerRow(workload, ' Ana ')).toBeUndefined()
  })

  it('puts the most overdue owners first, then the earliest due, then the owner name', () => {
    const workload = taskWorkload([
      system('a', [task('Cara', '2026-06-10'), task('Ben', '2026-06-10')]),
      system('b', [task('Ana', '2026-06-11'), task('Dina', '2026-06-16')]),
    ], NOON)
    expect(workload.owners.map(row => row.owner)).toEqual(['Ben', 'Cara', 'Ana', 'Dina'])
  })

  it('counts a failed task source as unavailable and an unscanned one separately', () => {
    const workload = taskWorkload([
      system('a', null),
      system('b', undefined),
      system('c', []),
      system('d', [task('Ana', '2026-06-14')]),
    ], NOON)
    expect(workload.unavailable).toBe(1)
    expect(workload.unscanned).toBe(1)
    expect(ownerRow(workload, 'Ana')?.open).toBe(1)
  })

  it('carries counts and dates only, never the thread a task came from', () => {
    const workload = taskWorkload([
      system('a', [{ ...task('Ana', '2026-06-14'), thread: 'not a real thread id' }]),
    ], NOON)
    expect(Object.keys(workload)).toEqual(['owners', 'unavailable', 'unscanned'])
    expect(Object.keys(workload.owners[0] ?? {}).sort()).toEqual(['dueToday', 'earliest', 'open', 'overdue', 'owner', 'systems'])
  })
})
