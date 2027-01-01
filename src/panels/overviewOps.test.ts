import { describe, expect, it } from 'vitest'
import { evidenceWordOf, freshnessWordsOf, ownerReadsOf, ownershipWordsOf, questionRowsOf } from './overviewOps.ts'
import type { QuestionRow } from './overviewOps.ts'
import type { Question } from '../rules/engine.ts'
import type { Dossier } from '../io/dossier.ts'
import type { StoredDiagram } from '../io/storage.ts'
import { edge, model, node } from '../testing/fixtures.ts'

/** One question of one rule, asked of one place. */
const asked = (severity: Question['severity'], targetId: string, why = 'Because it is not said.', question = 'Who calls this when it is slow?'): Question => ({
  ruleId: 'core-no-owner',
  packId: 'core',
  severity,
  question,
  why,
  findings: [{ ruleId: 'core-no-owner', packId: 'core', severity, targetId, question, why }],
})

const diagramOf = (id: string, name: string, extra: Partial<StoredDiagram> = {}): StoredDiagram => ({
  id,
  name,
  model: model([node('api', 'service'), node('db', 'database')]),
  viewport: { x: 0, y: 0, zoom: 1 },
  savedAt: 1,
  systemId: '',
  parent: null,
  ...extra,
})

describe('the questions an operational reader is shown', () => {
  it('keeps each question precise to its diagram, however the blocks are named alike', () => {
    const first = diagramOf('d1', 'Orders, inside')
    const second = diagramOf('d2', 'Billing, inside')
    const rows = questionRowsOf(
      [
        { diagramId: 'd1', name: 'Orders, inside', questions: [asked('warn', 'api')], nameOf: (targetId) => (targetId === 'api' ? 'Orders API' : 'Orders store') },
        { diagramId: 'd2', name: 'Billing, inside', questions: [asked('warn', 'api')], nameOf: (targetId) => (targetId === 'api' ? 'Billing API' : 'Billing store') },
      ],
      [first, second],
    )
    expect(rows).toHaveLength(2)
    // Same strength, so the diagrams stand in name order — but each row names its own diagram's block.
    expect(rows[0]).toMatchObject({ diagramId: 'd2', targets: [{ targetId: 'api', name: 'Billing API' }] })
    expect(rows[1]).toMatchObject({ diagramId: 'd1', targets: [{ targetId: 'api', name: 'Orders API' }] })
  })

  it('puts the worst first', () => {
    const rows = questionRowsOf(
      [
        {
          diagramId: 'd1',
          name: 'Orders, inside',
          questions: [asked('info', 'db'), asked('high', 'api'), asked('warn', 'api', 'Because retries pile up.', 'What happens when the calls queue?')],
          nameOf: () => 'Orders API',
        },
      ],
      [diagramOf('d1', 'Orders, inside')],
    )
    expect(rows.map((row) => row.severity)).toEqual(['high', 'warn', 'info'])
  })

  it('says when a question reads what nobody confirmed', () => {
    const inferred = {
      ...diagramOf('d1', 'Orders, inside'),
      model: model([{ ...node('api', 'service'), evidence: { '': { origin: 'inferred' as const } } }, node('db', 'database')]),
    }
    const recorded = {
      ...diagramOf('d2', 'Billing, inside'),
      model: model([{ ...node('api', 'service'), evidence: { '': { origin: 'human' as const, actor: 'Asha' } } }]),
    }
    const rows = questionRowsOf(
      [
        { diagramId: 'd1', name: 'Orders, inside', questions: [asked('high', 'api')], nameOf: () => 'Orders API' },
        { diagramId: 'd2', name: 'Billing, inside', questions: [asked('high', 'api')], nameOf: () => 'Billing API' },
      ],
      [inferred, recorded],
    )
    // Both are the worst there is, so name order stands: Billing (recorded) first, Orders (inferred) second.
    expect(rows[0]!.unconfirmed).toBe(false)
    expect(rows[1]!.unconfirmed).toBe(true)
  })
})

describe('what the evidence record says of a target', () => {
  it('keeps human confirmation independent of origin and respects reopened unknowns', () => {
    const diagram = { ...diagramOf('d1', 'Orders'), model: model([
      { ...node('api', 'service'), evidence: { '': { origin: 'inferred', confirmedBy: 'Ada' } } },
      { ...node('db', 'database'), evidence: { '': { origin: 'human', certainty: 'unknown' } } },
    ]) }
    expect(evidenceWordOf([diagram], 'd1', 'api')).toBe('recorded')
    expect(evidenceWordOf([diagram], 'd1', 'db')).toBe('unknown')
  })

  it('tells a confirmed word from an unconfirmed one, and silence from both', () => {
    const diagram = {
      ...diagramOf('d1', 'Orders, inside'),
      model: model([
        { ...node('api', 'service'), evidence: { '': { origin: 'human' as const } } },
        { ...node('db', 'database'), evidence: { '': { origin: 'generated' as const, tool: 'importer' } } },
      ]),
    }
    expect(evidenceWordOf([diagram], 'd1', 'api')).toBe('recorded')
    expect(evidenceWordOf([diagram], 'd1', 'db')).toBe('unconfirmed')
    expect(evidenceWordOf([diagram], 'd1', 'gone')).toBeNull()
    expect(evidenceWordOf([diagram], 'd2', 'api')).toBeNull()
  })
})

describe('how the reading and its ownership stand', () => {
  const dossier = (diagrams: Dossier['diagrams']): Dossier => ({ name: 'Orders platform', diagrams })

  it('says how fresh the reviews are, and never more than that', () => {
    expect(freshnessWordsOf(dossier([]))).toBeNull()
    const never = freshnessWordsOf(dossier([{ id: 'd1', name: 'One', blocks: [] }, { id: 'd2', name: 'Two', blocks: [] }]))
    expect(never?.said).toContain('no diagram of the system has been reviewed')
    const stale = freshnessWordsOf(
      dossier([
        { id: 'd1', name: 'One', checked: { by: 'Asha', at: '2026-01-01' }, stale: true, blocks: [] },
        { id: 'd2', name: 'Two', checked: { by: 'Asha', at: '2026-12-01' }, blocks: [] },
      ]),
    )
    expect(stale?.said).toContain('2 of 2 diagrams reviewed')
    expect(stale?.said).toContain('1 over 90 days since a review')
  })

  it('counts the parts that name an owner apart from those that name none', () => {
    const count = ownershipWordsOf(
      dossier([
        {
          id: 'd1',
          name: 'One',
          blocks: [
            { id: 'api', name: 'API', type: 'service', owner: 'Asha', links: [], questions: 0 },
            { id: 'db', name: 'Store', type: 'database', owner: 'Payments', ownerFrom: 'the group', links: [], questions: 0 },
            { id: 'q', name: 'Queue', type: 'queue', links: [], questions: 0 },
          ],
        },
      ]),
    )
    expect(count).toEqual({ owned: 2, unowned: 1 })
  })
})

/** A row shape the questions list is rendered from, for a typing check only. */
const _row: QuestionRow = {
  diagramId: 'd1',
  diagramName: 'One',
  severity: 'high',
  question: 'Who calls this?',
  why: 'Because.',
  unconfirmed: false,
  targets: [{ targetId: 'api', name: 'API', key: 'core:core-no-owner:high:Because.:Who calls this?' }],
}
void _row

/** A dossier by hand, of the shape `dossierOf` builds once it has read each block's owner. */
const dossierReading = (diagrams: readonly [id: string, blocks: readonly [id: string, owner?: string, from?: string][]][]): Dossier => ({
  name: 'Orders',
  diagrams: diagrams.map(([id, blocks]) => ({
    id,
    name: id,
    blocks: blocks.map(([blockId, owner, from]) => ({
      id: blockId,
      name: blockId,
      type: 'service',
      links: [],
      questions: 0,
      ...(owner === undefined ? {} : { owner }),
      ...(from === undefined ? {} : { ownerFrom: from }),
    })),
  })),
})

describe('who owns each place a question asks about', () => {
  const dossier = dossierReading([['d1', [['api', 'Payments team'], ['db', 'Platform team', 'the diagram'], ['queue']]]])
  const reads = ownerReadsOf(dossier, [])

  it('reads a block\u2019s own owner, an inherited one with where it was read from, and a block nobody owns', () => {
    expect(reads('d1', 'api')).toEqual([{ owner: 'Payments team' }])
    expect(reads('d1', 'db')).toEqual([{ owner: 'Platform team', from: 'the diagram' }])
    expect(reads('d1', 'queue')).toEqual([{}])
    // A place the dossier does not list, and no connection of the diagram: nothing is said of it.
    expect(reads('d1', 'elsewhere')).toBeUndefined()
  })

  it('reads both ends of a connection, each as its own block is read', () => {
    const members = [
      diagramOf('d1', 'Orders, inside', {
        model: model([node('api', 'service'), node('db', 'database'), node('queue', 'queue')], [edge('api', 'db', {}, 'e1'), edge('db', 'queue', {}, 'e2')]),
      }),
    ]
    const ofConnection = ownerReadsOf(dossier, members)
    expect(ofConnection('d1', 'e1')).toEqual([{ owner: 'Payments team' }, { owner: 'Platform team', from: 'the diagram' }])
    expect(ofConnection('d1', 'e2')).toEqual([{ owner: 'Platform team', from: 'the diagram' }, {}])
  })

  it('keeps apart two places whose ids would run together were they joined with a space', () => {
    // A diagram's id and a block's may hold a space. Joined with one, the two pairs below read alike: "pay ments api".
    const running = dossierReading([
      ['pay ments', [['api', 'Payments team']]],
      ['pay', [['ments api', 'Ledger team']]],
    ])
    const apart = ownerReadsOf(running, [])
    expect(apart('pay', 'ments api')).toEqual([{ owner: 'Ledger team' }])
    expect(apart('pay ments', 'api')).toEqual([{ owner: 'Payments team' }])
  })
})
