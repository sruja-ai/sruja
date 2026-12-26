import { describe, expect, it } from 'vitest'
import type { Model } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import type { PackManifest } from '../packs/types.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Condition } from './conditions.ts'
import { runRules } from './engine.ts'
import type { ConditionRule } from './types.ts'

const PERSONAL = ['personal', 'sensitiveHealth']

/** A pack that adds a data classification to every block and connection, the way a real one would. */
const privacy: PackManifest = {
  id: 'privacy',
  name: 'Privacy',
  version: '1.0.0',
  description: '',
  propertyExtensions: [
    {
      targets: ['node'],
      props: [
        { key: 'dataClass', label: 'Data class', type: 'enum', options: [], default: 'none' },
        { key: 'retentionDays', label: 'Retention', type: 'number', nullable: true, default: null },
        { key: 'region', label: 'Region', type: 'text' },
      ],
    },
    { targets: ['edge'], props: [{ key: 'dataCarried', label: 'Data carried', type: 'multienum', options: [], default: [] }] },
  ],
}

/** Another pack's block that is a special kind of a core block. */
const vaults: PackManifest = {
  id: 'vaults',
  name: 'Vaults',
  version: '1.0.0',
  description: '',
  palette: [{ type: 'vault', label: 'Vault', icon: 'vault', colour: '#333333', category: 'Data', extends: 'database', defaults: {}, props: [] }],
}

const RULES = 'rules'

/** The ids of the blocks and connections one data-written rule asks about, left as the core pack's own questions are. */
function asked(rule: Omit<ConditionRule, 'id' | 'severity' | 'question' | 'why'>, m: Model, packs: PackManifest[] = [privacy]): string[] {
  const whole: ConditionRule = { id: 'asks', severity: 'high', question: 'Why?', why: 'Because.', ...rule }
  const rulePack: PackManifest = { id: RULES, name: 'Rules', version: '1.0.0', description: '', rules: [whole] }
  return runRules(m, [core, ...packs, rulePack])
    .filter((finding) => finding.packId === RULES)
    .map((finding) => finding.targetId)
}

describe('a rule written as data', () => {
  const system = model(
    [node('svc1', 'service', { instances: 1 }), node('svc2', 'service', { instances: 3 }), node('db1', 'database'), node('cache1', 'cache')],
    [edge('svc1', 'db1'), edge('svc1', 'cache1', { call: 'async' })],
  )

  it('asks about every block, or every connection', () => {
    expect(asked({ appliesTo: ['node'] }, system)).toEqual(['svc1', 'svc2', 'db1', 'cache1'])
    expect(asked({ appliesTo: ['edge'] }, system)).toEqual(['svc1->db1', 'svc1->cache1'])
  })

  it('asks about the blocks of one type, and about special kinds of that type', () => {
    const withVault = model([...system.nodes, node('vault1', 'vault')], system.edges)

    expect(asked({ appliesTo: ['database'] }, withVault, [privacy, vaults])).toEqual(['db1', 'vault1'])
    expect(asked({ appliesTo: ['#short-lived'] }, system)).toEqual(['cache1'])
    expect(asked({ appliesTo: ['database', 'queue'] }, withVault, [privacy, vaults])).toEqual(['db1', 'vault1'])
  })

  it('asks about nothing when nothing matches', () => {
    expect(asked({ appliesTo: ['queue'] }, system)).toEqual([])
  })

  it('compares a property with a value', () => {
    const equal: Condition = { prop: 'instances', eq: 1 }
    const notEqual: Condition = { prop: 'instances', ne: 1 }
    const oneOf: Condition = { prop: 'instances', in: [1, 3] }

    expect(asked({ appliesTo: ['service'], when: equal }, system)).toEqual(['svc1'])
    expect(asked({ appliesTo: ['service'], when: notEqual }, system)).toEqual(['svc2'])
    expect(asked({ appliesTo: ['service'], when: oneOf }, system)).toEqual(['svc1', 'svc2'])
  })

  it('compares a number with a bound', () => {
    expect(asked({ appliesTo: ['service'], when: { prop: 'instances', gt: 1 } }, system)).toEqual(['svc2'])
    expect(asked({ appliesTo: ['service'], when: { prop: 'instances', gte: 1, lte: 1 } }, system)).toEqual(['svc1'])
    expect(asked({ appliesTo: ['service'], when: { prop: 'instances', lt: 3 } }, system)).toEqual(['svc1'])
  })

  it('reads a property that is not stored as the default of its field', () => {
    const classified = model([node('db1', 'database', { dataClass: 'personal' }), node('db2', 'database')])

    expect(asked({ appliesTo: ['database'], when: { prop: 'dataClass', eq: 'none' } }, classified)).toEqual(['db2'])
    expect(asked({ appliesTo: ['database'], when: { prop: 'dataClass', ne: 'none' } }, classified)).toEqual(['db1'])
    expect(asked({ appliesTo: ['edge'], when: { prop: 'call', eq: 'sync' } }, system)).toEqual(['svc1->db1'])
  })

  it('tells a set property from one that is null, empty or missing', () => {
    const stored = model([
      node('a', 'database', { retentionDays: null }),
      node('b', 'database', { retentionDays: 0 }),
      node('c', 'database', { region: '' }),
      node('d', 'database'),
    ])

    expect(asked({ appliesTo: ['database'], when: { prop: 'retentionDays', isSet: false } }, stored)).toEqual(['a', 'c', 'd'])
    expect(asked({ appliesTo: ['database'], when: { prop: 'retentionDays', isSet: true } }, stored)).toEqual(['b'])
    expect(asked({ appliesTo: ['database'], when: { prop: 'region', isEmpty: true } }, stored)).toEqual(['a', 'b', 'c', 'd'])
  })

  it('treats whitespace as missing evidence while preserving zero and false', () => {
    const stored = model([
      node('spaces', 'database', { owner: '   ' }),
      node('tab', 'database', { owner: '\t' }),
      node('nbsp', 'database', { owner: '\u00a0' }),
      node('missing', 'database'),
      node('null', 'database', { owner: null }),
      node('named', 'database', { owner: ' Finance ' }),
      node('zero', 'database', { owner: 0 }),
      node('false', 'database', { owner: false }),
    ])

    expect(asked({ appliesTo: ['database'], when: { prop: 'owner', isEmpty: true } }, stored))
      .toEqual(['spaces', 'tab', 'nbsp', 'missing', 'null'])
    expect(asked({ appliesTo: ['database'], when: { prop: 'owner', isSet: true } }, stored))
      .toEqual(['named', 'zero', 'false'])
  })

  it('looks inside a list', () => {
    const flows = model([node('a', 'service'), node('b', 'service')], [
      edge('a', 'b', { dataCarried: ['none', 'anonymised'] }, 'declared-none'),
      edge('b', 'a', { dataCarried: ['sensitiveHealth'] }, 'declared-health'),
    ])

    expect(asked({ appliesTo: ['edge'], when: { prop: 'dataCarried', includesAny: PERSONAL } }, flows)).toEqual(['declared-health'])
    expect(asked({ appliesTo: ['edge'], when: { prop: 'dataCarried', isEmpty: true } }, flows)).toEqual([])
    expect(asked({ appliesTo: ['edge'], when: { prop: 'dataCarried', isEmpty: true } }, system)).toEqual(['svc1->db1', 'svc1->cache1'])
  })

  it('combines conditions', () => {
    expect(asked({ appliesTo: ['service'], when: { all: [{ prop: 'instances', eq: 1 }, { prop: 'stateless', eq: true }] } }, system)).toEqual(['svc1'])
    expect(asked({ appliesTo: ['service'], when: { any: [{ prop: 'instances', eq: 1 }, { prop: 'instances', eq: 2 }] } }, system)).toEqual(['svc1'])
    expect(asked({ appliesTo: ['service'], when: { not: { prop: 'instances', eq: 1 } } }, system)).toEqual(['svc2'])
    // Several comparisons in one object all have to hold.
    expect(asked({ appliesTo: ['service'], when: { prop: 'instances', eq: 1, gt: 2 } }, system)).toEqual([])
  })

  it('asks about the connections of a block', () => {
    expect(asked({ appliesTo: ['node'], when: { hasIncoming: true } }, system)).toEqual(['db1', 'cache1'])
    expect(asked({ appliesTo: ['node'], when: { hasIncoming: { prop: 'call', eq: 'async' } } }, system)).toEqual(['cache1'])
    expect(asked({ appliesTo: ['node'], when: { hasOutgoing: true } }, system)).toEqual(['svc1'])
    // A block linked to itself is both ends of that connection.
    const loop = model([node('db1', 'database')], [edge('db1', 'db1')])
    expect(asked({ appliesTo: ['database'], when: { hasIncoming: true } }, loop)).toEqual(['db1'])
  })

  it('asks about the block at each end of a connection', () => {
    expect(asked({ appliesTo: ['edge'], when: { from: { prop: 'instances', eq: 1 } } }, system)).toEqual(['svc1->db1', 'svc1->cache1'])
    expect(asked({ appliesTo: ['edge'], when: { to: { prop: 'replicas', eq: 1 } } }, system)).toEqual(['svc1->db1'])

    const classified = model([node('a', 'service', { dataClass: 'personal' }), node('b', 'service'), node('c', 'service', { dataClass: 'personal' })], [
      edge('a', 'b', {}, 'personal-out'),
      edge('b', 'c', {}, 'personal-in'),
    ])
    expect(asked({ appliesTo: ['edge'], when: { from: { prop: 'dataClass', in: PERSONAL } } }, classified)).toEqual(['personal-out'])
    expect(asked({ appliesTo: ['edge'], when: { to: { prop: 'dataClass', in: PERSONAL } } }, classified)).toEqual(['personal-in'])
  })

  it('nests: a connection that matches, coming from a block that matches', () => {
    const carriesPersonal: Condition = {
      any: [
        { prop: 'dataCarried', includesAny: PERSONAL },
        { all: [{ prop: 'dataCarried', isEmpty: true }, { from: { prop: 'dataClass', in: PERSONAL } }] },
      ],
    }
    const fed = model([node('a', 'service', { dataClass: 'personal' }), node('b', 'database', { dataClass: 'personal' }), node('c', 'service')], [
      edge('a', 'b', {}, 'undeclared'),
      edge('a', 'b', { dataCarried: ['none'] }, 'said-none'),
      edge('a', 'b', { dataCarried: ['personal'] }, 'said-personal'),
      edge('c', 'b', {}, 'nothing-personal'),
    ])

    expect(asked({ appliesTo: ['edge'], when: carriesPersonal }, fed)).toEqual(['undeclared', 'said-personal'])
    expect(asked({ appliesTo: ['node'], when: { hasIncoming: carriesPersonal } }, fed)).toEqual(['b'])
  })

  it('carries its reference and its suggestion to the finding', () => {
    const finding = runRules(system, [
      core,
      {
        id: RULES,
        name: 'Rules',
        version: '1.0.0',
        description: '',
        rules: [
          {
            id: 'single',
            severity: 'warn',
            appliesTo: ['service'],
            when: { prop: 'instances', eq: 1 },
            question: 'What if it stops?',
            why: 'One copy is one point of failure.',
            suggestion: 'Run two.',
            ref: 'Company standard 4 (confirm with the platform team)',
          },
        ],
      },
    ]).find((candidate) => candidate.ruleId === 'single')

    expect(finding).toMatchObject({
      ruleId: 'single',
      packId: RULES,
      severity: 'warn',
      targetId: 'svc1',
      question: 'What if it stops?',
      why: 'One copy is one point of failure.',
      suggestion: 'Run two.',
      ref: 'Company standard 4 (confirm with the platform team)',
    })
  })
})
