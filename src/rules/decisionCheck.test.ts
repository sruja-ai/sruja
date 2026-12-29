import { describe, expect, it } from 'vitest'
import { bindingOptions } from '../model/bindingOptions.ts'
import { supersedeDecision } from '../model/decisions.ts'
import type { PackManifest } from '../packs/types.ts'
import { access, bindingFor, paymentsDrawing, withBindings } from '../testing/decisionBindingsFixture.ts'
import { edge } from '../testing/fixtures.ts'
import { decisionCheckOf } from './decisionCheck.ts'

/*
 * What checking a drawing against its bound decisions says (#1124), read from the list the file
 * carries. A connection the check covered is counted; a connection it could not read is named;
 * anything it could not settle as a whole is one unresolved check, never a clean result.
 */

const empty = { checked: 0, allowed: 0, violated: 0, violations: [], edgeUnknowns: [] }

describe('checking a drawing against its bound decisions', () => {
  it('counts every covered connection and names the conflicting ones', () => {
    const drawing = withBindings(paymentsDrawing([access('svc-payments', 'db-payments', 'reads'), access('svc-reporting', 'db-payments', 'read-write')]), [bindingFor()])
    const check = decisionCheckOf(drawing, 'top')

    expect(check).toEqual({
      records: 1,
      checked: 2,
      allowed: 1,
      violated: 1,
      violations: [{ decisionId: 'd1', diagramId: 'top', databaseId: 'db-payments', edgeId: 'svc-reporting->db-payments', callerId: 'svc-reporting', serviceId: 'svc-payments' }],
      edgeUnknowns: [],
      unresolved: [],
      standing: 'violated',
    })
  })

  it('holds only with something checked and nothing open', () => {
    const holds = withBindings(paymentsDrawing([access('svc-payments', 'db-payments', 'reads')]), [bindingFor()])
    expect(decisionCheckOf(holds)).toMatchObject({ ...empty, checked: 1, allowed: 1, unresolved: [], standing: 'holds' })
  })

  it('nothing to check is unresolved', () => {
    const check = decisionCheckOf(withBindings(paymentsDrawing(), [bindingFor()]))
    expect(check).toMatchObject({ ...empty, unresolved: [{ source: 'decision-binding', decisionId: 'd1', reasons: ['no-applicable-access'] }], standing: 'unresolved' })
  })

  it('a missing service is unresolved with nothing covered', () => {
    const check = decisionCheckOf(withBindings(paymentsDrawing([access('svc-reporting', 'db-payments', 'writes')]), [bindingFor({ serviceId: 'svc-gone' })]))
    expect(check).toMatchObject({ ...empty, unresolved: [{ source: 'decision-binding', decisionId: 'd1', reasons: ['service-not-found'] }], standing: 'unresolved' })
  })

  it('an unread record is unresolved', () => {
    const check = decisionCheckOf(withBindings(paymentsDrawing(), [{ ...bindingFor(), version: 2 }]))
    expect(check).toMatchObject({ ...empty, records: 0, unresolved: [{ source: 'decision-binding', at: 0, reasons: ['unsupported-binding-version'] }], standing: 'unresolved' })
  })

  it('a superseded decision is unresolved until a person acts', () => {
    const drawing = supersedeDecision(withBindings(paymentsDrawing([access('svc-payments', 'db-payments', 'reads')]), [bindingFor()]), 'd1', { statement: 'Ledger may reach it too.' })
    const check = decisionCheckOf(drawing)
    expect(check).toMatchObject({ ...empty, unresolved: [{ source: 'decision-binding', decisionId: 'd1', reasons: ['decision-superseded'] }], standing: 'unresolved' })
  })

  it('an edge it cannot read is named, keeps the whole check unresolved, and is one of its unresolved checks', () => {
    const takes = edge('svc-reporting', 'db-payments', { interaction: 'takes' }, 'rpt-takes')
    const check = decisionCheckOf(withBindings(paymentsDrawing([access('svc-payments', 'db-payments', 'reads'), takes]), [bindingFor()]))
    expect(check).toMatchObject({ records: 1, checked: 1, allowed: 1, violated: 0, violations: [], standing: 'unresolved' })
    expect(check.edgeUnknowns).toEqual([{ reason: 'direction-ambiguous', edgeId: 'rpt-takes', decisionId: 'd1', serviceId: 'svc-payments', databaseId: 'db-payments' }])
    expect(check.unresolved).toEqual([{ source: 'decision-binding', decisionId: 'd1', edgeId: 'rpt-takes', reasons: ['direction-ambiguous'] }])
  })

  it('no binding, no check', () => {
    expect(decisionCheckOf(paymentsDrawing([access('svc-reporting', 'db-payments', 'writes')]))).toEqual({ records: 0, ...empty, unresolved: [], standing: 'unresolved' })
  })

  it('two records for one decision are one unresolved check', () => {
    const check = decisionCheckOf(withBindings(paymentsDrawing(), [bindingFor(), bindingFor({ serviceId: 'svc-reporting' })]))
    expect(check.unresolved).toEqual([{ source: 'decision-binding', decisionId: 'd1', at: 0, reasons: ['duplicate-record'] }])
    expect(check.standing).toBe('unresolved')
  })

  it('recognizes services and databases supplied by active packs', () => {
    const awsPack: PackManifest = {
      id: 'aws',
      name: 'AWS',
      version: '1.0.0',
      description: 'AWS blocks',
      palette: [
        { type: 'rds', label: 'RDS', extends: 'database', colour: 'slate', category: 'Data' },
        { type: 'ecs', label: 'ECS', extends: 'service', colour: 'slate', category: 'Compute' },
      ],
    }
    const base = paymentsDrawing()
    const cloud = withBindings(
      {
        ...base,
        nodes: [
          { id: 'svc-payments', type: 'ecs', name: 'Payments', props: {} },
          { id: 'db-payments', type: 'rds', name: 'Payments DB', props: {} },
        ],
        edges: [access('svc-payments', 'db-payments', 'reads')],
      },
      [bindingFor()],
    )
    expect(bindingOptions(cloud, 'database', [awsPack])).toEqual([{ id: 'db-payments', name: 'Payments DB' }])
    expect(bindingOptions(cloud, 'service', [awsPack])).toEqual([{ id: 'svc-payments', name: 'Payments' }])
    expect(decisionCheckOf(cloud, '', [awsPack])).toMatchObject({ checked: 1, allowed: 1, unresolved: [], standing: 'holds' })
  })
})
