import { describe, expect, it } from 'vitest'
import { addDecision, supersedeDecision } from './decisions.ts'
import { previewDatabaseAccess, type DatabaseAccessBinding } from './databaseAccess.ts'
import { removeElements, updateBlock } from './ops.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Decision, Model, ModelEdge, ModelNode } from './types.ts'

/*
 * The pure check behind #1124: one accepted decision bound to a permitted service and the one
 * database it may reach straight into. Every case here is a drawing plus a binding, so what the
 * check says is what a preview before saving would say.
 */

const PAYMENTS = 'svc-payments'
const PAYMENTS_DB = 'db-payments'
const REPORTING = 'svc-reporting'
const DIAGRAM = 'top'

const blocks = [node(PAYMENTS, 'service'), node(PAYMENTS_DB, 'database'), node(REPORTING, 'service')]

const bind = (over: Partial<DatabaseAccessBinding> = {}): DatabaseAccessBinding =>
  ({ version: 1, decisionId: 'd1', serviceId: PAYMENTS, databaseId: PAYMENTS_DB, ...over })

/** The drawing with the decision recorded on the database, so its id is the `d1` the binding names. */
const decided = (edges: ModelEdge[], extra: ModelNode[] = []): Model =>
  addDecision(model([...blocks, ...extra], edges), PAYMENTS_DB, { statement: 'Only Payments may directly access the Payments DB.' })

describe('the database access of one bound decision (#1124)', () => {
  it('checks every direct data access into the bound database: the permitted service’s allowed, any other caller’s a violation', () => {
    const drawn = decided([
      edge(PAYMENTS, PAYMENTS_DB, { interaction: 'reads' }),
      edge(REPORTING, PAYMENTS_DB, { interaction: 'read-write' }, 'rpt-db'),
      edge('svc-finance', PAYMENTS_DB, { interaction: 'writes' }, 'fin-db'),
      // Out of scope: a call to the permitted service, an access into another database, the database reaching outward.
      edge(REPORTING, PAYMENTS, { interaction: 'call' }),
      edge(REPORTING, 'db-other', { interaction: 'writes' }),
      edge(PAYMENTS_DB, REPORTING, { interaction: 'writes' }),
    ], [node('svc-finance', 'service')])
    const preview = previewDatabaseAccess(drawn, DIAGRAM, bind())

    expect(preview.standing).toBe('violated')
    expect(preview.coverage).toEqual([
      { edgeId: `${PAYMENTS}->${PAYMENTS_DB}`, callerId: PAYMENTS, interaction: 'reads', standing: 'allowed' },
      { edgeId: 'rpt-db', callerId: REPORTING, interaction: 'read-write', standing: 'violated' },
      { edgeId: 'fin-db', callerId: 'svc-finance', interaction: 'writes', standing: 'violated' },
    ])
    expect(preview.violations).toEqual([
      { decisionId: 'd1', diagramId: DIAGRAM, databaseId: PAYMENTS_DB, edgeId: 'rpt-db', callerId: REPORTING, serviceId: PAYMENTS },
      { decisionId: 'd1', diagramId: DIAGRAM, databaseId: PAYMENTS_DB, edgeId: 'fin-db', callerId: 'svc-finance', serviceId: PAYMENTS },
    ])
    expect(preview.unknowns).toEqual([])
  })

  it('holds only when at least one access was checked and every one of them is the permitted service’s', () => {
    const drawn = decided([
      edge(PAYMENTS, PAYMENTS_DB, { interaction: 'reads' }),
      edge(PAYMENTS, PAYMENTS_DB, { interaction: 'read-write' }, 'svc-db-2'),
      edge(REPORTING, PAYMENTS, { interaction: 'call' }),
      edge(REPORTING, 'db-other', { interaction: 'reads' }),
      edge(PAYMENTS_DB, REPORTING, { interaction: 'writes' }),
    ])
    const preview = previewDatabaseAccess(drawn, DIAGRAM, bind())

    expect(preview.standing).toBe('holds')
    expect(preview.coverage).toEqual([
      { edgeId: `${PAYMENTS}->${PAYMENTS_DB}`, callerId: PAYMENTS, interaction: 'reads', standing: 'allowed' },
      { edgeId: 'svc-db-2', callerId: PAYMENTS, interaction: 'read-write', standing: 'allowed' },
    ])
    expect(preview.violations).toEqual([])
    expect(preview.unknowns).toEqual([])
  })

  it('never holds when the check has nothing to cover', () => {
    const quiet = previewDatabaseAccess(decided([]), DIAGRAM, bind())
    expect(quiet.standing).toBe('unresolved')
    expect(quiet.coverage).toEqual([])
    expect(quiet.violations).toEqual([])
    expect(quiet.unknowns).toEqual([{ reason: 'no-applicable-access' }])

    const unclearOnly = previewDatabaseAccess(decided([edge(REPORTING, PAYMENTS_DB, { interaction: 'call' })]), DIAGRAM, bind())
    expect(unclearOnly.standing).toBe('unresolved')
    expect(unclearOnly.unknowns).toEqual([
      { reason: 'connection-unclassified', edgeId: `${REPORTING}->${PAYMENTS_DB}` },
      { reason: 'no-applicable-access' },
    ])
  })

  it('says what a connection into the database does not settle, instead of deciding about it', () => {
    const unclear = ['call', 'sends', 'stream', 'uses', 'depends', 'implements', 'unspecified'] as const
    const edges = unclear.map((interaction, at) => edge(REPORTING, PAYMENTS_DB, { interaction }, `e${at}`))
    const preview = previewDatabaseAccess(decided(edges), DIAGRAM, bind())

    expect(preview.standing).toBe('unresolved')
    expect(preview.coverage).toEqual([])
    expect(preview.violations).toEqual([])
    expect(preview.unknowns).toEqual([
      ...unclear.map((_, at) => ({ reason: 'connection-unclassified', edgeId: `e${at}` })),
      { reason: 'no-applicable-access' },
    ])
  })

  it('reads a takes arrow into the database as an unclear direction, since the sentence makes the database the one acting', () => {
    const preview = previewDatabaseAccess(decided([edge(REPORTING, PAYMENTS_DB, { interaction: 'takes' })]), DIAGRAM, bind())

    expect(preview.standing).toBe('unresolved')
    expect(preview.violations).toEqual([])
    expect(preview.unknowns).toEqual([
      { reason: 'direction-ambiguous', edgeId: `${REPORTING}->${PAYMENTS_DB}` },
      { reason: 'no-applicable-access' },
    ])
  })

  it('does not decide from a reference the drawing does not have, and names each one it misses', () => {
    const drawn = decided([edge(PAYMENTS, PAYMENTS_DB, { interaction: 'reads' })])
    const preview = previewDatabaseAccess(drawn, DIAGRAM, bind({ decisionId: 'd9', serviceId: 'svc-nowhere', databaseId: 'db-nowhere' }))

    expect(preview.standing).toBe('unresolved')
    expect(preview.coverage).toEqual([])
    expect(preview.violations).toEqual([])
    expect(preview.unknowns).toEqual([
      { reason: 'decision-not-found', referenceId: 'd9' },
      { reason: 'service-not-found', referenceId: 'svc-nowhere' },
      { reason: 'database-not-found', referenceId: 'db-nowhere' },
    ])
  })

  it('does not decide from an id two entries claim', () => {
    const twice = {
      ...model([...blocks], []),
      decisions: [
        { id: 'd1', target: PAYMENTS_DB, statement: 'One claim.', status: 'accepted' as const },
        { id: 'd1', target: PAYMENTS_DB, statement: 'Another claim.', status: 'accepted' as const },
      ],
      nodes: [...blocks, { ...node(PAYMENTS, 'service') }, { ...node(PAYMENTS_DB, 'database') }],
    }
    const preview = previewDatabaseAccess(twice, DIAGRAM, bind())

    expect(preview.standing).toBe('unresolved')
    expect(preview.coverage).toEqual([])
    expect(preview.unknowns).toEqual([
      { reason: 'decision-duplicated', referenceId: 'd1' },
      { reason: 'node-duplicated', referenceId: PAYMENTS },
      { reason: 'node-duplicated', referenceId: PAYMENTS_DB },
    ])
  })

  it('leaves the check unresolved when a bound block is not the kind the binding speaks of', () => {
    const drawn = decided([edge(REPORTING, PAYMENTS_DB, { interaction: 'writes' })])
    const retyped = (id: string, type: string) => ({ ...drawn, nodes: drawn.nodes.map((one) => (one.id === id ? { ...one, type } : one)) })

    // A type change turns the bound store into a cache: the binding no longer speaks of what is there.
    const asCache = previewDatabaseAccess(retyped(PAYMENTS_DB, 'cache'), DIAGRAM, bind())
    expect(asCache.standing).toBe('unresolved')
    expect(asCache.coverage).toEqual([])
    expect(asCache.violations).toEqual([])
    expect(asCache.unknowns).toEqual([{ reason: 'unsupported-database-type', referenceId: PAYMENTS_DB }])

    const asQueue = previewDatabaseAccess(retyped(PAYMENTS, 'queue'), DIAGRAM, bind())
    expect(asQueue.unknowns).toEqual([{ reason: 'unsupported-service-type', referenceId: PAYMENTS }])

    // A type neither core nor the drawing defines is not silently read as a service or a database either.
    const asMystery = previewDatabaseAccess(retyped(PAYMENTS_DB, 'mystery'), DIAGRAM, bind())
    expect(asMystery.unknowns).toEqual([{ reason: 'unsupported-database-type', referenceId: PAYMENTS_DB }])
  })

  it('counts a kind of service or database as its canonical kind', () => {
    const drawn = addDecision(model([
      node('gw', 'apiGateway'),
      node(PAYMENTS_DB, 'searchIndex'),
      node(REPORTING, 'service'),
    ], [
      edge('gw', PAYMENTS_DB, { interaction: 'read-write' }),
      edge(REPORTING, PAYMENTS_DB, { interaction: 'writes' }, 'rpt-db'),
    ]), PAYMENTS_DB, { statement: 'Only the gateway may reach straight into the payment search index.' })
    const preview = previewDatabaseAccess(drawn, DIAGRAM, bind({ serviceId: 'gw' }))

    expect(preview.standing).toBe('violated')
    expect(preview.coverage).toEqual([
      { edgeId: 'gw->db-payments', callerId: 'gw', interaction: 'read-write', standing: 'allowed' },
      { edgeId: 'rpt-db', callerId: REPORTING, interaction: 'writes', standing: 'violated' },
    ])
  })

  it('reads the kinds the drawing itself defines the same way', () => {
    const drawn = addDecision({
      ...model([node(PAYMENTS, 'paymentService'), node(PAYMENTS_DB, 'paymentStore')], [edge(PAYMENTS, PAYMENTS_DB, { interaction: 'reads' })]),
      blocks: [
        { type: 'paymentService', label: 'Payment service', colour: '#0f62fe', category: 'Services', extends: 'service' },
        { type: 'paymentStore', label: 'Payment store', colour: '#0f62fe', category: 'Data stores', extends: 'database' },
      ],
    }, PAYMENTS_DB, { statement: 'Only Payments may directly access the payment store.' })
    const preview = previewDatabaseAccess(drawn, DIAGRAM, bind())

    expect(preview.standing).toBe('holds')
    expect(preview.coverage).toEqual([
      { edgeId: `${PAYMENTS}->${PAYMENTS_DB}`, callerId: PAYMENTS, interaction: 'reads', standing: 'allowed' },
    ])
    expect(preview.unknowns).toEqual([])
  })

  it('does not decide when one id is bound as both the service and the database', () => {
    const drawn = decided([edge(REPORTING, PAYMENTS_DB, { interaction: 'writes' })])
    const preview = previewDatabaseAccess(drawn, DIAGRAM, bind({ serviceId: PAYMENTS_DB }))

    expect(preview.standing).toBe('unresolved')
    expect(preview.coverage).toEqual([])
    expect(preview.violations).toEqual([])
    expect(preview.unknowns).toEqual([{ reason: 'same-service-and-database', referenceId: PAYMENTS_DB }])
  })

  it('does not decide from a superseded decision, and stays off the successor until a person binds it', () => {
    let drawn = decided([edge(REPORTING, PAYMENTS_DB, { interaction: 'writes' })])
    const first = drawn.decisions?.[0]?.id ?? ''
    drawn = supersedeDecision(drawn, first, { statement: 'Payments and Ledger may both reach the Payments DB.' })

    const old = previewDatabaseAccess(drawn, DIAGRAM, bind({ decisionId: first }))
    expect(old.standing).toBe('unresolved')
    expect(old.coverage).toEqual([])
    expect(old.violations).toEqual([])
    expect(old.unknowns).toEqual([{ reason: 'decision-superseded', referenceId: first }])

    const successor = (drawn.decisions ?? []).find((one) => one.supersedes === first)
    if (!successor) return
    expect(successor.status).toBe('accepted')
    const rebound = previewDatabaseAccess(drawn, DIAGRAM, bind({ decisionId: successor.id }))
    expect(rebound.standing).toBe('violated')
    expect(rebound.violations).toEqual([
      { decisionId: successor.id, diagramId: DIAGRAM, databaseId: PAYMENTS_DB, edgeId: `${REPORTING}->${PAYMENTS_DB}`, callerId: REPORTING, serviceId: PAYMENTS },
    ])
  })

  it('does not decide from a decision whose standing is not the accepted one', () => {
    const recorded = decided([edge(REPORTING, PAYMENTS_DB, { interaction: 'writes' })])
    const withdrawn = { ...recorded, decisions: [{ id: 'd1', target: PAYMENTS_DB, statement: 'Only Payments may directly access the Payments DB.', status: 'withdrawn' }] as unknown as Decision[] }
    const preview = previewDatabaseAccess(withdrawn, DIAGRAM, bind())

    expect(preview.standing).toBe('unresolved')
    expect(preview.coverage).toEqual([])
    expect(preview.violations).toEqual([])
    expect(preview.unknowns).toEqual([{ reason: 'decision-not-accepted', referenceId: 'd1' }])
  })

  it('renaming the bound blocks leaves the check on the same ids', () => {
    const edges = [edge(REPORTING, PAYMENTS_DB, { interaction: 'reads' })]
    const before = previewDatabaseAccess(decided(edges), DIAGRAM, bind())
    const renamed = updateBlock(updateBlock(decided(edges), PAYMENTS, { name: 'Billing' }), PAYMENTS_DB, { name: 'Ledger store' })

    expect(previewDatabaseAccess(renamed, DIAGRAM, bind())).toEqual(before)
  })

  it('does not follow a reused display name to another block', () => {
    const twins = [
      { ...node(PAYMENTS, 'service'), name: 'Payments' },
      { ...node(PAYMENTS_DB, 'database'), name: 'Payments DB' },
      { ...node('db-twin', 'database'), name: 'Payments DB' },
      node(REPORTING, 'service'),
    ]
    const drawn = addDecision(model(twins, [
      edge(PAYMENTS, PAYMENTS_DB, { interaction: 'reads' }),
      edge(REPORTING, 'db-twin', { interaction: 'writes' }),
    ]), PAYMENTS_DB, { statement: 'Only Payments may directly access the Payments DB.' })
    const preview = previewDatabaseAccess(drawn, DIAGRAM, bind())

    // The write into the same-named twin is out of scope: the binding stayed on its own database id.
    expect(preview.standing).toBe('holds')
    expect(preview.coverage).toEqual([
      { edgeId: `${PAYMENTS}->${PAYMENTS_DB}`, callerId: PAYMENTS, interaction: 'reads', standing: 'allowed' },
    ])
    expect(preview.violations).toEqual([])
  })

  it('does not decide an access whose caller the drawing does not define', () => {
    const preview = previewDatabaseAccess(decided([edge('svc-ghost', PAYMENTS_DB, { interaction: 'reads' }, 'ghost-db')]), DIAGRAM, bind())

    expect(preview.standing).toBe('unresolved')
    expect(preview.coverage).toEqual([])
    expect(preview.violations).toEqual([])
    expect(preview.unknowns).toEqual([
      { reason: 'caller-not-found', edgeId: 'ghost-db', referenceId: 'svc-ghost' },
      { reason: 'no-applicable-access' },
    ])
  })

  it('says unknown when two blocks claim a violating caller’s id, instead of naming a finding', () => {
    const drawn = decided([edge(REPORTING, PAYMENTS_DB, { interaction: 'reads' }, 'rpt-db')])
    const doubled = { ...drawn, nodes: [...drawn.nodes, { ...node(REPORTING, 'service') }] }
    const preview = previewDatabaseAccess(doubled, DIAGRAM, bind())

    expect(preview.standing).toBe('unresolved')
    expect(preview.coverage).toEqual([])
    expect(preview.violations).toEqual([])
    expect(preview.unknowns).toEqual([
      { reason: 'node-duplicated', edgeId: 'rpt-db', referenceId: REPORTING },
      { reason: 'no-applicable-access' },
    ])
  })

  it('does not decide from two connections into the database that share one id', () => {
    const drawn = decided([
      edge(PAYMENTS, PAYMENTS_DB, { interaction: 'reads' }, 'shared'),
      edge(REPORTING, PAYMENTS_DB, { interaction: 'writes' }, 'shared'),
    ])
    const preview = previewDatabaseAccess(drawn, DIAGRAM, bind())

    // One id names an allowed and a violating access: neither is a finding to point at.
    expect(preview.standing).toBe('unresolved')
    expect(preview.coverage).toEqual([])
    expect(preview.violations).toEqual([])
    expect(preview.unknowns).toEqual([
      { reason: 'edge-id-duplicated', edgeId: 'shared' },
      { reason: 'edge-id-duplicated', edgeId: 'shared' },
      { reason: 'no-applicable-access' },
    ])
  })

  it('rejects a relevant connection id claimed elsewhere, and a blank one', () => {
    const drawn = decided([
      edge(REPORTING, PAYMENTS_DB, { interaction: 'writes' }, 'rpt-db'),
      edge(REPORTING, 'db-other', { interaction: 'reads' }, 'rpt-db'),
      edge(PAYMENTS, PAYMENTS_DB, { interaction: 'reads' }, '   '),
    ])
    const preview = previewDatabaseAccess(drawn, DIAGRAM, bind())

    expect(preview.standing).toBe('unresolved')
    expect(preview.violations).toEqual([])
    expect(preview.unknowns).toEqual([
      { reason: 'edge-id-duplicated', edgeId: 'rpt-db' },
      { reason: 'edge-id-blank' },
      { reason: 'no-applicable-access' },
    ])
  })

  it('leaves a legacy connection that says only whether the caller waits unsettled', () => {
    const drawn = decided([
      edge(REPORTING, PAYMENTS_DB, { call: 'sync' }, 'old-read'),
      edge(REPORTING, PAYMENTS_DB, { call: 'async' }, 'old-send'),
    ])
    const preview = previewDatabaseAccess(drawn, DIAGRAM, bind())

    expect(preview.standing).toBe('unresolved')
    expect(preview.coverage).toEqual([])
    expect(preview.violations).toEqual([])
    expect(preview.unknowns).toEqual([
      { reason: 'connection-unclassified', edgeId: 'old-read' },
      { reason: 'connection-unclassified', edgeId: 'old-send' },
      { reason: 'no-applicable-access' },
    ])
  })

  it('leaves the check unresolved when a bound block is gone, not cleared', () => {
    const edges = [edge(PAYMENTS, PAYMENTS_DB, { interaction: 'reads' })]

    const withoutDatabase = previewDatabaseAccess(removeElements(decided(edges), [PAYMENTS_DB], []), DIAGRAM, bind())
    expect(withoutDatabase.standing).toBe('unresolved')
    expect(withoutDatabase.unknowns).toEqual([{ reason: 'database-not-found', referenceId: PAYMENTS_DB }])

    const withoutService = previewDatabaseAccess(removeElements(decided(edges), [PAYMENTS], []), DIAGRAM, bind())
    expect(withoutService.standing).toBe('unresolved')
    expect(withoutService.unknowns).toEqual([{ reason: 'service-not-found', referenceId: PAYMENTS }])
  })

  it('does not read a binding written for another version', () => {
    const drawn = decided([edge(REPORTING, PAYMENTS_DB, { interaction: 'writes' })])
    const later = { ...bind(), version: 2 } as unknown as DatabaseAccessBinding
    const preview = previewDatabaseAccess(drawn, DIAGRAM, later)

    expect(preview.standing).toBe('unresolved')
    expect(preview.coverage).toEqual([])
    expect(preview.violations).toEqual([])
    expect(preview.unknowns).toEqual([{ reason: 'unsupported-binding-version' }])
  })
})
