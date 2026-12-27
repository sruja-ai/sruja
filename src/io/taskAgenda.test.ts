import { describe, expect, it } from 'vitest'
import type { OpenTask } from './openTasks.ts'
import type { PortfolioSystem } from './portfolio.ts'
import { taskAgenda } from './taskAgenda.ts'

// Midday local stamps keep calendar-day arithmetic consistent across time zones.
const stamp = (year: number, month: number, day: number) => new Date(year, month - 1, day, 12, 0).getTime()
const NOON = stamp(2026, 6, 15)

const THREAD_A = '11111111-1111-4111-8111-111111111111'
const THREAD_B = '22222222-2222-4222-8222-222222222222'

const task = (owner: string, due: string, extra: Partial<OpenTask> = {}): OpenTask => ({
  owner,
  due,
  version: 1,
  ...extra,
})

const system = (
  id: string,
  tasks?: OpenTask[] | null,
  overrides: Partial<PortfolioSystem> = {},
): PortfolioSystem => ({
  id,
  name: id,
  owner: 'PrivateSystemOwner',
  drawings: [],
  incomplete: false,
  tasks,
  ...overrides,
})

describe('taskAgenda', () => {
  it('filters by all, overdue, today, and week while always reporting today and through as local +7 days', () => {
    const systems = [
      system('sys-a', [
        task('Ana', '2026-06-14', { version: 2 }), // overdue
        task('Ana', '2026-06-15', { version: 3 }), // today
        task('Ana', '2026-06-16', { version: 4 }), // week start (tomorrow)
        task('Ana', '2026-06-22', { version: 5 }), // week end (+7 inclusive)
        task('Ana', '2026-06-23', { version: 6 }), // beyond week (+8)
      ]),
    ]

    const all = taskAgenda(systems, NOON, '', 'all')
    expect(all.today).toBe('2026-06-15')
    expect(all.through).toBe('2026-06-22')
    expect(all.items.map((item) => item.due)).toEqual([
      '2026-06-14',
      '2026-06-15',
      '2026-06-16',
      '2026-06-22',
      '2026-06-23',
    ])

    const overdue = taskAgenda(systems, NOON, '', 'overdue')
    expect(overdue.today).toBe('2026-06-15')
    expect(overdue.through).toBe('2026-06-22')
    expect(overdue.items.map((item) => item.due)).toEqual(['2026-06-14'])

    const today = taskAgenda(systems, NOON, '', 'today')
    expect(today.today).toBe('2026-06-15')
    expect(today.through).toBe('2026-06-22')
    expect(today.items.map((item) => item.due)).toEqual(['2026-06-15'])

    const week = taskAgenda(systems, NOON, '', 'week')
    expect(week.today).toBe('2026-06-15')
    expect(week.through).toBe('2026-06-22')
    expect(week.items.map((item) => item.due)).toEqual(['2026-06-16', '2026-06-22'])
  })

  it.each([
    ['month end (Jan -> Feb)', stamp(2026, 1, 28), '2026-01-28', '2026-02-04'],
    ['non-leap February (Feb -> Mar)', stamp(2026, 2, 25), '2026-02-25', '2026-03-04'],
    ['leap February (Feb -> Mar)', stamp(2028, 2, 25), '2028-02-25', '2028-03-03'],
    ['year end (Dec -> Jan)', stamp(2026, 12, 28), '2026-12-28', '2027-01-04'],
  ])('handles calendar rollover for %s', (_label, at, expectedToday, expectedThrough) => {
    const agenda = taskAgenda([
      system('roll', [task('Ana', expectedToday), task('Ana', expectedThrough)]),
    ], at, '', 'week')

    expect(agenda.today).toBe(expectedToday)
    expect(agenda.through).toBe(expectedThrough)
    expect(agenda.items.map((item) => item.due)).toEqual([expectedThrough])
  })

  it('orders items ascending by due date, then title, then owner', () => {
    const systems = [
      system('id-z', [
        task('Cara', '2026-06-16'),
        task('Ana', '2026-06-16'),
        task('Ben', '2026-06-14'),
      ], { name: 'Beta' }),
      system('id-a', [
        task('Ben', '2026-06-16'),
        task('Dina', '2026-06-14'),
      ], { name: 'Alpha' }),
    ]

    const agenda = taskAgenda(systems, NOON, '', 'all')
    expect(agenda.items.map((item) => [item.due, item.title, item.owner])).toEqual([
      ['2026-06-14', 'Alpha', 'Dina'],
      ['2026-06-14', 'Beta', 'Ben'],
      ['2026-06-16', 'Alpha', 'Ben'],
      ['2026-06-16', 'Beta', 'Ana'],
      ['2026-06-16', 'Beta', 'Cara'],
    ])
  })

  it('filters by exact trimmed owner label and treats blank owner filter as all', () => {
    const systems = [
      system('s1', [
        task(' Ana ', '2026-06-15'),
        task('Anais', '2026-06-15'),
        task('ana', '2026-06-15'),
        task('   ', '2026-06-15'),
        task('Ben', '2026-06-16'),
      ]),
    ]

    const onlyAna = taskAgenda(systems, NOON, '  Ana  ', 'all')
    expect(onlyAna.items.map((item) => [item.owner, item.due])).toEqual([['Ana', '2026-06-15']])

    const allOwners = taskAgenda(systems, NOON, '   ', 'all')
    expect(allOwners.items.map((item) => item.owner)).toEqual(['ana', 'Ana', 'Anais', 'Ben'])
  })

  it('counts null task sources as unavailable and undefined as unscanned separately from empty queues', () => {
    const systems = [
      system('failed', null),
      system('unscanned', undefined),
      system('empty', []),
      system('ready', [task('Ben', '2026-06-15')]),
    ]

    const agenda = taskAgenda(systems, NOON, 'Ana', 'overdue')
    expect(agenda.unavailable).toBe(1)
    expect(agenda.unscanned).toBe(1)
    expect(agenda.items).toEqual([])
  })

  it('keeps identical thread ids from two different systems as separate items', () => {
    const systems = [
      system('share-1', [task('Ana', '2026-06-15', { version: 2, thread: THREAD_A })], { name: 'Billing' }),
      system('share-2', [task('Ana', '2026-06-15', { version: 5, thread: THREAD_A })], { name: 'Orders' }),
    ]

    const agenda = taskAgenda(systems, NOON, '', 'all')
    expect(agenda.items).toEqual([
      { share: 'share-1', title: 'Billing', owner: 'Ana', due: '2026-06-15', version: 2, thread: THREAD_A },
      { share: 'share-2', title: 'Orders', owner: 'Ana', due: '2026-06-15', version: 5, thread: THREAD_A },
    ])
  })

  it('handles 100 systems deterministically across available, unavailable, and unscanned entries', () => {
    const systems = Array.from({ length: 100 }, (_, index) => {
      const id = `sys-${String(index).padStart(3, '0')}`
      if (index % 10 === 0) return system(id, null, { name: `System ${String(index).padStart(3, '0')}` })
      if (index % 10 === 1) return system(id, undefined, { name: `System ${String(index).padStart(3, '0')}` })
      return system(
        id,
        [task(index % 2 === 0 ? 'Ana' : 'Ben', index < 50 ? '2026-06-14' : '2026-06-18', { version: index + 1 })],
        { name: `System ${String(index).padStart(3, '0')}` },
      )
    })

    const agenda = taskAgenda(systems, NOON, '', 'all')
    expect(agenda.unavailable).toBe(10)
    expect(agenda.unscanned).toBe(10)
    expect(agenda.items).toHaveLength(80)
    expect(agenda.items[0]).toMatchObject({ share: 'sys-002', title: 'System 002', owner: 'Ana', due: '2026-06-14', version: 3 })
    expect(agenda.items.at(-1)).toMatchObject({ share: 'sys-099', title: 'System 099', owner: 'Ben', due: '2026-06-18', version: 100 })
  })

  it('exposes only allowlisted fields and omits private system metadata', () => {
    const systems = [
      system(
        'share-priv',
        [
          task('Ana', '2026-06-15', { version: 3, thread: THREAD_B }),
          task('Ben', '2026-06-16', { version: 1 }),
        ],
        {
          name: 'Payments',
          owner: 'SecretOrgOwner',
          publishedAt: '2026-06-01T00:00:00Z',
          version: 9,
          standing: { outcome: 'approved', total: 1, approved: 1, changes: 0, lastApproved: 9 },
        },
      ),
    ]

    const agenda = taskAgenda(systems, NOON, '', 'all')
    expect(Object.keys(agenda).sort()).toEqual(['items', 'through', 'today', 'unavailable', 'unscanned'])
    expect(agenda.items).toHaveLength(2)
    for (const item of agenda.items) {
      const allowed = item.thread === undefined
        ? ['due', 'owner', 'share', 'title', 'version']
        : ['due', 'owner', 'share', 'thread', 'title', 'version']
      expect(Object.keys(item).filter((key) => item[key as keyof typeof item] !== undefined).sort()).toEqual(allowed)
    }
    const serialized = JSON.stringify(agenda)
    expect(serialized).not.toContain('SecretOrgOwner')
    expect(serialized).not.toContain('publishedAt')
    expect(serialized).not.toContain('drawings')
    expect(serialized).not.toContain('standing')
  })
})
