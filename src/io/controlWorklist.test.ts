import { describe, expect, it } from 'vitest'
import { packsOfModel } from '../packs/appRegistry.ts'
import type { Model } from '../model/types.ts'
import type { Policy } from '../rules/policyFormat.ts'
import type { CheckControl } from '../rules/policyControl.ts'
import { model, node } from '../testing/fixtures.ts'
import { controlWorklist } from './controlWorklist.ts'
import { portfolioFacts, portfolioScan, type PortfolioRow } from './portfolio.ts'

const NOW = Date.parse('2026-10-01T12:00:00Z')

function rule(id: string, control?: CheckControl): Policy['rules'][number] {
  return {
    id,
    appliesTo: ['database'],
    severity: 'warn',
    question: `Check ${id}?`,
    why: 'Audit coverage',
    ...(control ? { control } : {}),
  }
}

function makePolicy(id: string, rules: Policy['rules']): Policy {
  return {
    schemaVersion: 1,
    id,
    name: `Policy ${id}`,
    version: '1',
    maintainer: 'Risk',
    description: '',
    rules,
  }
}

function rowsOf(entries: Array<{ name: string; id?: string; drawings: Array<{ id: string; name: string; policies: Policy[] }> }>): PortfolioRow[] {
  const scan = portfolioScan(NOW, true)
  for (const [index, entry] of entries.entries()) {
    const members = entry.drawings.map(drawing => ({
      id: drawing.id,
      name: drawing.name,
      model: { ...model([node('db', 'database')]), policies: drawing.policies } satisfies Model,
    }))
    scan.add(
      { id: entry.id ?? `sys-${index}`, name: entry.name },
      members[0]!.model,
      members,
      packsOfModel,
    )
  }
  return portfolioFacts(scan.finish(), 1, 100)
}

describe('controlWorklist', () => {
  it('collects sorted unique trimmed nonblank owners and total across all controls regardless of filters', () => {
    const rows = rowsOf([
      {
        name: 'Billing',
        drawings: [
          {
            id: 'd1',
            name: 'Core',
            policies: [
              makePolicy('risk', [
                rule('r1', { owner: '  Zulu  ', reviewBy: '2026-12-01', evidence: 'Runbook' }),
                rule('r2', { owner: 'Alpha', reviewBy: '2026-12-01', evidence: 'Runbook' }),
                rule('r3', { owner: 'alpha', reviewBy: '2026-12-01', evidence: 'Runbook' }),
                rule('r4', { reviewBy: '2026-12-01', evidence: 'Runbook' }),
                rule('r5', { owner: '   ', reviewBy: '2026-12-01', evidence: 'Runbook' }),
              ]),
            ],
          },
        ],
      },
      {
        name: 'Orders',
        drawings: [
          {
            id: 'd2',
            name: 'API',
            policies: [
              makePolicy('ops', [
                rule('o1', { owner: 'Zulu', reviewBy: '2026-12-01', evidence: 'Ticket' }),
                rule('o2', { owner: 'Bravo', reviewBy: '2026-12-01', evidence: 'Ticket' }),
              ]),
            ],
          },
        ],
      },
    ])
    // Ensure controlWorklist trims/skips blanks even if a caller passes untrimmed control fields.
    const billingControls = rows.find(r => r.system.name === 'Billing')!.system.drawings[0]!.controls
    billingControls[0]!.owner = '  Zulu  '
    billingControls[4]!.owner = '   '

    const filtered = controlWorklist(rows, '  Zulu  ', 'overdue')
    expect(filtered.owners).toEqual(['alpha', 'Alpha', 'Bravo', 'Zulu'])
    expect(filtered.total).toBe(7)
    expect(filtered.items).toEqual([])
  })

  it('filters owner by null (all), empty string (unassigned), and exact trimmed case-sensitive match', () => {
    const rows = rowsOf([
      {
        name: 'Checkout',
        drawings: [
          {
            id: 'd1',
            name: 'Flow',
            policies: [
              makePolicy('sec', [
                rule('exact', { owner: 'Platform', reviewBy: '2026-11-01', evidence: 'Log' }),
                rule('lower', { owner: 'platform', reviewBy: '2026-11-01', evidence: 'Log' }),
                rule('prefix', { owner: 'Platform Ops', reviewBy: '2026-11-01', evidence: 'Log' }),
                rule('missing', { reviewBy: '2026-11-01', evidence: 'Log' }),
                rule('blank', { owner: '   ', reviewBy: '2026-11-01', evidence: 'Log' }),
              ]),
            ],
          },
        ],
      },
    ])
    const controls = rows[0]!.system.drawings[0]!.controls
    controls[0]!.owner = '  Platform  '
    controls[4]!.owner = '   '

    expect(controlWorklist(rows, null, 'all').items.map(i => i.control.check).sort()).toEqual([
      'sec/blank',
      'sec/exact',
      'sec/lower',
      'sec/missing',
      'sec/prefix',
    ])
    expect(controlWorklist(rows, '', 'all').items.map(i => i.control.check).sort()).toEqual([
      'sec/blank',
      'sec/missing',
    ])
    expect(controlWorklist(rows, '  Platform  ', 'all').items.map(i => i.control.check)).toEqual(['sec/exact'])
  })

  it('filters by issue kind and excludes silent controls from issue views', () => {
    const rows = rowsOf([
      {
        name: 'Payments',
        drawings: [
          {
            id: 'd1',
            name: 'Ledger',
            policies: [
              makePolicy('p', [
                rule('silent', { owner: 'Team', reviewBy: '2026-12-01', evidence: 'Audit log' }),
                rule('no-owner', { reviewBy: '2026-12-01', evidence: 'Audit log' }),
                rule('no-date', { owner: 'Team', evidence: 'Audit log' }),
                rule('overdue', { owner: 'Team', reviewBy: '2026-09-01', evidence: 'Audit log' }),
                rule('no-evidence', { owner: 'Team', reviewBy: '2026-12-01' }),
                rule('all-gaps', {}),
              ]),
            ],
          },
        ],
      },
    ])

    expect(controlWorklist(rows, null, 'all').items.map(i => i.control.check).sort()).toEqual([
      'p/all-gaps',
      'p/no-date',
      'p/no-evidence',
      'p/no-owner',
      'p/overdue',
      'p/silent',
    ])
    expect(controlWorklist(rows, null, 'owner').items.map(i => i.control.check).sort()).toEqual([
      'p/all-gaps',
      'p/no-owner',
    ])
    expect(controlWorklist(rows, null, 'date').items.map(i => i.control.check).sort()).toEqual([
      'p/all-gaps',
      'p/no-date',
    ])
    expect(controlWorklist(rows, null, 'overdue').items.map(i => i.control.check)).toEqual(['p/overdue'])
    expect(controlWorklist(rows, null, 'evidence').items.map(i => i.control.check).sort()).toEqual([
      'p/all-gaps',
      'p/no-evidence',
    ])
  })

  it('orders overdue earliest first, then missing date, then upcoming earliest first', () => {
    const rows = rowsOf([
      {
        name: 'Core',
        drawings: [
          {
            id: 'd1',
            name: 'Main',
            policies: [
              makePolicy('ord', [
                rule('up-late', { owner: 'A', reviewBy: '2027-01-15', evidence: 'Doc' }),
                rule('no-date', { owner: 'A', evidence: 'Doc' }),
                rule('over-mid', { owner: 'A', reviewBy: '2026-08-10', evidence: 'Doc' }),
                rule('up-early', { owner: 'A', reviewBy: '2026-10-01', evidence: 'Doc' }),
                rule('over-old', { owner: 'A', reviewBy: '2026-01-05', evidence: 'Doc' }),
              ]),
            ],
          },
        ],
      },
    ])

    const result = controlWorklist(rows, null, 'all')
    expect(result.items.map(i => i.control.check)).toEqual([
      'ord/over-old',
      'ord/over-mid',
      'ord/no-date',
      'ord/up-early',
      'ord/up-late',
    ])
  })

  it('keeps the same check across different systems as separate items with matching row and drawing', () => {
    const shared = makePolicy('soc2', [
      rule('backup', { owner: 'SRE', reviewBy: '2026-09-15', evidence: 'Restore drill' }),
    ])
    const rows = rowsOf([
      { name: 'Alpha', drawings: [{ id: 'a1', name: 'Alpha API', policies: [shared] }] },
      { name: 'Beta', drawings: [{ id: 'b1', name: 'Beta API', policies: [shared] }] },
    ])

    const result = controlWorklist(rows, 'SRE', 'overdue')
    expect(result.total).toBe(2)
    expect(result.items).toHaveLength(2)
    expect(result.items.map(item => [item.row.system.name, item.drawing.name, item.control.check]).sort()).toEqual([
      ['Alpha', 'Alpha API', 'soc2/backup'],
      ['Beta', 'Beta API', 'soc2/backup'],
    ])
    for (const item of result.items) {
      expect(rows).toContain(item.row)
      expect(item.row.system.drawings).toContain(item.drawing)
      expect(item.drawing.controls).toContain(item.control)
    }
  })

  it('handles 100 systems deterministically without mutating source rows', () => {
    const rows = rowsOf(
      Array.from({ length: 100 }, (_, i) => {
        const owner = i % 5 === 0 ? undefined : `Owner-${String(i % 4).padStart(2, '0')}`
        const reviewBy = i % 3 === 0 ? '2026-09-01' : i % 3 === 1 ? undefined : '2026-12-15'
        const evidence = i % 2 === 0 ? 'Evidence doc' : undefined
        return {
          name: `System-${String(i).padStart(3, '0')}`,
          drawings: [
            {
              id: `d-${i}`,
              name: 'Main',
              policies: [makePolicy('gov', [rule('check', { owner, reviewBy, evidence })])],
            },
          ],
        }
      }),
    )
    const before = structuredClone(rows)

    const all = controlWorklist(rows, null, 'all')
    expect(all.total).toBe(100)
    expect(all.items).toHaveLength(100)
    expect(all.owners).toEqual(['Owner-00', 'Owner-01', 'Owner-02', 'Owner-03'])

    // Multiples of 3 in 0..99 -> 34 overdue; remainder 1 -> 33 missing date; remainder 2 -> 33 upcoming.
    const overdueCount = 34
    const missingDateCount = 33
    expect(all.items.slice(0, overdueCount).every(i => i.control.overdue)).toBe(true)
    expect(all.items.slice(overdueCount, overdueCount + missingDateCount).every(i => !i.control.reviewBy)).toBe(true)
    expect(all.items.slice(overdueCount + missingDateCount).every(i => !i.control.overdue && Boolean(i.control.reviewBy))).toBe(true)

    expect(controlWorklist(rows, '', 'all').items).toHaveLength(20)
    expect(controlWorklist(rows, null, 'overdue').items).toHaveLength(34)
    expect(controlWorklist(rows, null, 'date').items).toHaveLength(33)
    expect(controlWorklist(rows, null, 'evidence').items).toHaveLength(50)
    expect(rows).toEqual(before)
  })
})
