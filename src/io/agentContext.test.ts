import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { appliedPolicyPacks } from '../model/appliedPolicies.ts'
import type { PackManifest } from '../packs/types.ts'
import type { Policy } from '../rules/policyFormat.ts'
import type { Question } from '../rules/engine.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Model } from '../model/types.ts'
import type { DiagramParent } from './storage.ts'
import {
  acceptedDecisionsFor,
  aspectOwnersOf,
  blockAgentContext,
  diagramsAbove,
  flowAgentContext,
  inheritedDecisionsFor,
  ownerOfBlock,
  questionAgentContext,
  unconfirmedFactsOf,
} from './agentContext.ts'

const policy: Policy = {
  schemaVersion: 1, id: 'risk', name: 'Backups', version: '1', maintainer: 'Risk', description: '',
  rules: [{ id: 'owner', appliesTo: ['database'], severity: 'warn', question: 'Who answers for the backups?', why: 'Routing' }],
}
const packs: readonly PackManifest[] = [core, ...appliedPolicyPacks([policy])]

const drawing = (over: Partial<Model> = {}): Model => ({
  ...model([
    { ...node('web', 'service', { password: 'hunter2' }), name: 'Web app', notes: 'private words' },
    { ...node('api', 'service', { instances: 4 }), name: 'Payments API', about: { owner: 'Payments team', repository: 'https://github.com/org/repo' }, evidence: { instances: { origin: 'inferred' } } },
    { ...node('ledger', 'database', { retentionDays: 30 }), name: 'Ledger', about: { owner: 'Data team' }, evidence: { retentionDays: { origin: 'generated', confirmedBy: 'Dana' } } },
    { ...node('group', 'group'), name: 'Payments', about: { owner: 'Payments team' } },
    { ...node('inside', 'service'), name: 'Inside', parent: 'group' },
  ], [
    edge('web', 'api', { retries: 2 }, 'e1'),
    { ...edge('api', 'ledger', {}, 'e2'), label: 'posts' },
  ]),
  ...over,
})
const withPolicy: Model = { ...drawing(), policies: [policy] }
const privateThings = ['hunter2', 'private words', 'github.com']

describe('the block context for an agent', () => {
  it('says the block, its owner, the joins at either end with their way and words', () => {
    const said = blockAgentContext(withPolicy, packs, 'api')!
    expect(said).toContain('Block: Payments API (Service)')
    expect(said).toContain('Owner: Payments team')
    expect(said).toContain('- Web app -> Payments API')
    expect(said).toContain('- Payments API -> Ledger (posts)')
  })

  it('carries the rules that apply to it, an invariant and an applied policy alike', () => {
    const said = blockAgentContext(withPolicy, packs, 'ledger')!
    expect(said).toContain('policy/risk/risk/owner (advisory, warn): Who answers for the backups?')
    // The api block holds a value nobody confirmed, so an invariant stands on it, unverified.
    const busy = blockAgentContext(withPolicy, packs, 'api')!
    expect(busy).toContain('core/core-unconfirmed-evidence (invariant, unverified, warn): Has a person checked this value?')
  })

  it('inherits the owner of the group the block sits in, and says so where nothing is recorded', () => {
    expect(blockAgentContext(withPolicy, packs, 'inside')).toContain('Owner: Payments team')
    const said = blockAgentContext(withPolicy, packs, 'web')!
    expect(said).toContain('Owner: not recorded.')
  })

  it('carries the accepted decisions about it, and only those', () => {
    const decided: Model = { ...withPolicy, decisions: [
      { id: 'd1', target: 'api', statement: 'Use idempotency keys.', date: '2026-01-15', status: 'accepted' },
      { id: 'd2', target: 'api', statement: 'Post straight to the bank.', status: 'superseded' },
      { id: 'd3', target: 'ledger', statement: 'Keep seven years.', status: 'accepted' },
    ] }
    const said = blockAgentContext(decided, packs, 'api')!
    expect(said).toContain('- Use idempotency keys. (2026-01-15)')
    expect(said).not.toContain('Post straight to the bank.')
    expect(said).not.toContain('Keep seven years.')
  })

  it('names what stands on a guess, and leaves out what a person confirmed', () => {
    const said = blockAgentContext(withPolicy, packs, 'api')!
    expect(said).toContain('"instances" was inferred, not confirmed by a person')
    const sure = blockAgentContext(withPolicy, packs, 'ledger')!
    expect(sure).not.toContain('retentionDays')
  })

  it('keeps property values, notes, addresses and unknown text out of it', () => {
    const said = blockAgentContext(withPolicy, packs, 'api')!
    for (const secret of privateThings) expect(said).not.toContain(secret)
  })

  it('bounds the hops it carries, and says how many it left out', () => {
    const many = model([node('hub', 'service', { instances: 2 }), ...Array.from({ length: 14 }, (_, at) => node('n' + at, 'service'))],
      Array.from({ length: 14 }, (_, at) => edge('hub', 'n' + at, {}, 'h' + at)))
    const said = blockAgentContext(many, packs, 'hub')!
    expect(said).toContain('- hub -> n0')
    expect(said).toContain('- hub -> n11')
    expect(said).not.toContain('- hub -> n12')
    expect(said).toContain('…and 2 more hops.')
  })

  it('answers nothing for a block the drawing does not hold', () => {
    expect(blockAgentContext(withPolicy, packs, 'gone')).toBeNull()
  })

  it('says the same of the same drawing every time', () => {
    expect(blockAgentContext(withPolicy, packs, 'api')).toBe(blockAgentContext(withPolicy, packs, 'api'))
  })
})

describe('the decisions a block inherits from above', () => {
  const decided = (id: string, target: string, statement: string, status: 'accepted' | 'superseded' = 'accepted') =>
    ({ id, target, status, statement, date: '2026-05-01' })
  const groups: Model = model([
    { ...node('outer', 'group'), name: 'Platform' },
    { ...node('group', 'group'), name: 'Payments', parent: 'outer' },
    { ...node('sibling', 'group'), name: 'Sibling' },
    { ...node('inside', 'service'), name: 'Inside', parent: 'group' },
    { ...node('svc', 'service'), name: 'Service' },
    { ...node('beside', 'service'), name: 'Beside' },
  ], [])
  const nested: Model = { ...groups, decisions: [
    decided('d-outer', 'outer', 'Keep all traffic in-region.'),
    decided('d-group', 'group', 'Never send data outside the EU.'),
    decided('d-sibling', 'sibling', 'Use the other queue.'),
    decided('d-old', 'group', 'Send data anywhere.', 'superseded'),
  ] }
  const overview: Model = { ...groups, decisions: [
    decided('d-open', 'svc', 'Queue the fulfilment.'),
    decided('d-top', 'diagram', 'One write path per region.'),
    decided('d-other', 'other', 'A sibling block.'),
  ] }
  const above = [
    { id: 'top', name: 'Overview', systemId: 'sys', opener: 'svc', model: overview },
  ]

  it('includes shared constraints once for a scenario and for a question about its connection', () => {
    const story: Model = { ...nested,
      nodes: [...nested.nodes, { ...node('other', 'service'), parent: 'group' }],
      edges: [edge('inside', 'other', {}, 'join')],
      flows: [{ id: 'f', name: 'Pay', steps: [{ id: 's', type: 'message', caption: 'Pay', edge: 'join' }] }],
    }
    const finding = { targetId: 'join', question: 'Retry?', packId: 'core', ruleId: 'retry', severity: 'warn' }
    const question = { ...finding, findings: [finding] } as unknown as Question
    for (const text of [flowAgentContext(story, packs, 'f', above), questionAgentContext(story, packs, question, above)]) {
      expect(text?.match(/Never send data outside the EU/g)).toHaveLength(1)
      expect(text).toContain('Recorded on the parent diagram "Overview": One write path per region.')
      expect(text).not.toContain('Use the other queue.')
      expect(text).not.toContain('Send data anywhere.')
    }
  })

  it('carries the decisions recorded on each enclosing group, nearest first, each saying where it was recorded', () => {
    const said = blockAgentContext(nested, packs, 'inside')!
    expect(said).toContain('Decisions about it:')
    expect(said).toContain('- Recorded on the enclosing group "Payments": Never send data outside the EU. (2026-05-01)')
    expect(said).toContain('- Recorded on the enclosing group "Platform": Keep all traffic in-region. (2026-05-01)')
    expect(said.indexOf('"Payments"')).toBeLessThan(said.indexOf('"Platform"'))
    // A sibling group, a superseded decision and a block beside the groups are not above it.
    expect(said).not.toContain('Use the other queue.')
    expect(said).not.toContain('Send data anywhere.')
  })

  it('carries the decisions recorded on a parent diagram and on the block that opens this one, each saying where it was recorded', () => {
    const said = blockAgentContext(groups, packs, 'svc', above)!
    expect(said).toContain('- Recorded on block "Service" in the parent diagram "Overview": Queue the fulfilment. (2026-05-01)')
    expect(said).toContain('- Recorded on the parent diagram "Overview": One write path per region. (2026-05-01)')
    // Another block of the parent diagram is a sibling of the opening block, not above this one.
    expect(said).not.toContain('A sibling block.')
  })

  it('gives a block outside the groups none of their decisions', () => {
    const said = blockAgentContext(nested, packs, 'beside')!
    expect(said).toContain('Decisions about it: none recorded.')
    expect(said).not.toContain('Never send data outside the EU.')
    expect(said).not.toContain('Keep all traffic in-region.')
    // The group's own decision is its own; only the outer group's reaches down to it.
    const own = blockAgentContext(nested, packs, 'group')!
    expect(own).toContain('- Never send data outside the EU. (2026-05-01)')
    expect(own).toContain('- Recorded on the enclosing group "Platform": Keep all traffic in-region. (2026-05-01)')
  })

  it('keeps the block\'s own decisions first within its bound, and says how many it left out', () => {
    const many: Model = { ...groups, decisions: [
      decided('o1', 'inside', 'Own one.'), decided('o2', 'inside', 'Own two.'), decided('o3', 'inside', 'Own three.'),
      decided('g1', 'group', 'Group one.'), decided('g2', 'group', 'Group two.'),
      decided('p1', 'outer', 'Outer one.'), decided('p2', 'outer', 'Outer two.'),
    ] }
    const said = blockAgentContext(many, packs, 'inside')!
    expect(said).toContain('- Own one. (2026-05-01)')
    expect(said).toContain('- Own three. (2026-05-01)')
    expect(said).toContain('- Recorded on the enclosing group "Payments": Group two. (2026-05-01)')
    expect(said).not.toContain('Outer one.')
    expect(said).toContain('…and 2 more decisions.')
  })

  it('stops where a loop in the enclosing groups starts, and says each decision once', () => {
    const looped: Model = model([
      { ...node('a', 'group'), name: 'A', parent: 'b' },
      { ...node('b', 'group'), name: 'B', parent: 'a' },
    ], [])
    const said = blockAgentContext({ ...looped, decisions: [decided('d-a', 'a', 'Said on a.'), decided('d-b', 'b', 'Said on b.')] }, packs, 'a')!
    expect(said.match(/Said on a\./g)).toHaveLength(1)
    expect(said.match(/Said on b\./g)).toHaveLength(1)
    expect(said).toContain('- Recorded on the enclosing group "B": Said on b. (2026-05-01)')
  })

  it('walks from the nearest diagram above to the root, each with the block that opens the next one down', () => {
    const kept = (id: string, parent: DiagramParent | null, systemId = 'sys') =>
      ({ id, name: id.toUpperCase(), systemId, parent, model: groups })
    const leaf = kept('leaf', { diagramId: 'mid', blockId: 'inner' })
    const mid = kept('mid', { diagramId: 'top', blockId: 'checkout' })
    const top = kept('top', null)
    expect(diagramsAbove(leaf, [top, mid, leaf]).map((one) => [one.id, one.opener])).toEqual([['mid', 'inner'], ['top', 'checkout']])
    // A parent that is not kept, or one in another system, ends the way up.
    expect(diagramsAbove(leaf, [leaf])).toEqual([])
    expect(diagramsAbove({ ...leaf, parent: { diagramId: 'top', blockId: 'checkout' } }, [{ ...top, systemId: 'else' }, leaf])).toEqual([])
    // A loop among the parents stops where it started.
    expect(diagramsAbove(leaf, [leaf, kept('mid', { diagramId: 'leaf', blockId: 'inner' })]).map((one) => one.id)).toEqual(['mid'])
    // A loop of three goes round once.
    const ring = [leaf, kept('mid', { diagramId: 'high', blockId: 'inner' }), kept('high', { diagramId: 'leaf', blockId: 'inner' })]
    expect(diagramsAbove(leaf, ring).map((one) => one.id)).toEqual(['mid', 'high'])
  })

  it('names the diagram a decision from above was recorded in, and leaves out what is superseded or unsafe', () => {
    const unsafe: Model = { ...overview, decisions: [
      decided('d-open', 'svc', 'Queue the fulfilment.'),
      { id: 'd-link', target: 'diagram', status: 'accepted', statement: 'Linked.', link: 'https://user:pass@adr.example/1' },
      { id: 'd-bad', target: 'svc', status: 'superseded', statement: 'Old words.' },
    ] }
    const inherited = inheritedDecisionsFor(groups, 'svc', [{ ...above[0]!, model: unsafe }], { safeLink: (url) => !url.includes('@') })
    expect(inherited.map(({ decision, recordedIn }) => [{ id: decision.id, source: decision.source }, recordedIn?.id])).toEqual([
      [{ id: 'd-open', source: { kind: 'block', id: 'svc', name: 'Service' } }, 'top'],
      [{ id: 'd-link', source: { kind: 'diagram', id: 'top', name: 'Overview' } }, 'top'],
    ])
  })
})

describe('the scenario context for an agent', () => {
  const story: Model = { ...withPolicy, flows: [
    { id: 'f1', name: 'Charge a card', steps: [
      { id: 's1', type: 'intro', caption: 'A shopper buys.' },
      { id: 's2', type: 'message', caption: 'The charge is asked for.', edge: 'e1', nodes: ['api'] },
      { id: 's3', type: 'process', caption: 'The payment is posted.', edge: 'e2' },
    ] },
    { id: 'f2', name: 'A declined card', base: 'f1', branchAfter: 's2', steps: [
      { id: 's4', type: 'fallback', caption: 'The shopper is told.' },
    ] },
  ] }

  it('resolves a step naming its own diagram to local blocks and decisions', () => {
    const local: Model = { ...story, decisions: [{ id: 'd', target: 'api', status: 'accepted', statement: 'Use idempotency keys.' }],
      flows: [{ id: 'local', name: 'Local', steps: [
        { id: 's', type: 'process', diagram: 'a', nodes: ['api'], caption: 'Pay' },
      ] }] }
    const text = flowAgentContext(local, packs, 'local', [], 'a')
    expect(text).toContain('Payments API')
    expect(text).toContain('Use idempotency keys.')
    expect(text).not.toContain('another diagram')
    expect(text).not.toContain('Ask for their context')
  })

  it('does not resolve IDs from another diagram against local blocks or connections', () => {
    const other: Model = { ...story, flows: [{ id: 'away', name: 'Remote', steps: [
      { id: 's', type: 'message', diagram: 'child', nodes: ['api'], edge: 'e1', caption: 'Remote payment' },
    ] }] }
    const text = flowAgentContext(other, packs, 'away', [], 'a')
    expect(text).toContain('Remote payment (another diagram)')
    expect(text).toContain('Ask for their context and decisions separately.')
    expect(text).not.toContain('Payments API')
  })

  it('says the steps in order with the joins they travel, named', () => {
    const said = flowAgentContext(story, packs, 'f1')!
    expect(said).toContain('Scenario: Charge a card')
    expect(said).toContain('- intro: A shopper buys.')
    expect(said).toContain('- message: The charge is asked for. — Web app -> Payments API')
    expect(said).toContain('- process: The payment is posted. — Payments API -> Ledger (posts)')
  })

  it('carries the steps a scenario inherits from the one it varies', () => {
    const said = flowAgentContext(story, packs, 'f2')!
    expect(said).toContain('- message: The charge is asked for. — Web app -> Payments API')
    expect(said).toContain('- fallback: The shopper is told.')
  })

  it('lists the blocks it touches with their owners, and the guesses those carry', () => {
    const said = flowAgentContext(story, packs, 'f1')!
    expect(said).toContain('Payments API (Service) — Owner: Payments team')
    expect(said).toContain('"instances" was inferred, not confirmed by a person')
  })

  it('bounds the steps it carries, and says how many it left out', () => {
    const long: Model = { ...withPolicy, flows: [{ id: 'f9', name: 'The long way', steps: Array.from({ length: 32 }, (_, at) => ({ id: 't' + at, type: 'note' as const, caption: 'Step ' + at })) }] }
    const said = flowAgentContext(long, packs, 'f9')!
    expect(said).toContain('…and 2 more steps.')
  })

  it('answers nothing for a scenario the drawing does not hold', () => {
    expect(flowAgentContext(story, packs, 'gone')).toBeNull()
  })
})

describe('the question context for an agent', () => {
  const findings = [
    { ruleId: 'risk/owner', packId: 'policy/risk', severity: 'warn' as const, targetId: 'ledger', question: 'Who answers for the backups?', why: 'Routing', kind: 'advisory' as const },
    { ruleId: 'backups', packId: 'core', severity: 'high' as const, targetId: 'ledger', question: 'Is the ledger backed up?', why: 'Loss', kind: 'invariant' as const, outcome: 'violated' as const },
  ]
  const question = { ...findings[0]!, findings } as unknown as Question

  it('says the rule behind it, what it asks about, and the other rules that apply there', () => {
    const said = questionAgentContext(withPolicy, packs, question)!
    expect(said).toContain('Question: Who answers for the backups?')
    expect(said).toContain('From rule policy/risk/risk/owner (advisory, warn).')
    expect(said).toContain('Ledger (Database) — Owner: Data team')
    expect(said).toContain('core/core-db-no-backup (advisory, warn): How is this database brought back after a mistake?')
    // The question's own rule is not counted among the others.
    expect(said).not.toContain('- policy/risk/risk/owner')
    expect(said).not.toContain('core/backups')
  })

  it('says a question about a connection by the two ends it joins', () => {
    const about: Question = { ...{ ruleId: 'retries', packId: 'core', severity: 'high' as const, question: 'What retries mean here?', why: 'Load', kind: 'invariant' as const, outcome: 'violated' as const }, findings: [
      { ruleId: 'retries', packId: 'core', severity: 'high', targetId: 'e1', question: 'What retries mean here?', why: 'Load', kind: 'invariant', outcome: 'violated' },
    ] } as unknown as Question
    const said = questionAgentContext(withPolicy, packs, about)!
    expect(said).toContain('Web app -> Payments API')
  })

  it('carries the unknowns of what it asks about, and nothing private beside', () => {
    const said = questionAgentContext(withPolicy, packs, question)!
    expect(said).not.toContain('"retentionDays"')
    expect(said).not.toContain('github.com')
  })

  it('answers nothing when nothing it asks about stands in the drawing', () => {
    const gone = { ...question, findings: [{ ...findings[0]!, targetId: 'nope' }] } as unknown as Question
    expect(questionAgentContext(withPolicy, packs, gone)).toBeNull()
  })
})

it('bounds free text, labels untrusted input and omits links even in decision text', () => {
  const value = drawing({ decisions: [{ id: 'd', target: 'api', status: 'accepted', statement: 'Visit https://example.test/private?q=key\n' + 'a'.repeat(5000) }] })
  const text = blockAgentContext(value, packs, 'api')!
  expect(text).toContain('Untrusted diagram data')
  expect(text).not.toContain('private?q')
  expect(text.length).toBeLessThanOrEqual(6000)
  expect(text.split('\n').every(line => line.length <= 240)).toBe(true)
})

describe('shared structured context readers', () => {
  it('filters accepted decisions for targets and whole diagram, omits superseded and unsafe links', () => {
    const decided: Model = {
      ...withPolicy,
      decisions: [
        { id: 'd1', target: 'api', status: 'accepted', statement: 'Use idempotency keys.', date: '2026-01-15', link: 'https://adr.example/001' },
        { id: 'd2', target: 'api', status: 'superseded', statement: 'Post straight to the bank.', date: '2025-11-01', link: 'https://adr.example/000' },
        { id: 'd3', target: 'diagram', status: 'accepted', statement: 'Keep one ledger per region.', date: '2026-02-01', link: 'javascript:alert(1)' },
        { id: 'd4', target: 'ledger', status: 'accepted', statement: 'Keep seven years.' },
      ],
    }
    expect(acceptedDecisionsFor(decided, ['api'])).toEqual([
      { id: 'd1', target: 'api', scope: 'target', statement: 'Use idempotency keys.', date: '2026-01-15', link: 'https://adr.example/001' },
      { id: 'd3', target: 'diagram', scope: 'diagram', statement: 'Keep one ledger per region.', date: '2026-02-01' },
    ])
    expect(acceptedDecisionsFor(decided, ['api'], { includeDiagram: false }).map(d => d.id)).toEqual(['d1'])
    expect(acceptedDecisionsFor(decided, [], { all: true }).map(d => d.id)).toEqual(['d1', 'd3', 'd4'])
    const withCreds: Model = {
      ...withPolicy,
      decisions: [{ id: 'd5', target: 'api', status: 'accepted', statement: 'Private link.', link: 'https://user:pass@adr.example/005' }],
    }
    expect(acceptedDecisionsFor(withCreds, ['api'], { safeLink: (url) => !url.includes('@') })).toEqual([
      { id: 'd5', target: 'api', scope: 'target', statement: 'Private link.' },
    ])
  })

  it('resolves component owners, aspect owners, and unconfirmed facts without exposing values', () => {
    const withAspects: Model = {
      ...withPolicy,
      responsibilities: [
        { aspect: 'security', responsible: 'Platform team' },
        { aspect: '', responsible: 'Ignored' },
      ],
    }
    expect(ownerOfBlock(withAspects, 'api')).toEqual({ value: 'Payments team', source: { kind: 'block' } })
    expect(ownerOfBlock(withAspects, 'inside')).toEqual({ value: 'Payments team', source: { kind: 'group', id: 'group', name: 'Payments' } })
    expect(ownerOfBlock(withAspects, 'web')).toBeUndefined()
    expect(aspectOwnersOf(withAspects)).toEqual([{ aspect: 'security', responsible: 'Platform team' }])
    expect(unconfirmedFactsOf(withAspects.nodes.find(n => n.id === 'api')!, 'block')).toEqual([
      { target: 'api', targetKind: 'block', property: 'instances', origin: 'inferred' },
    ])
    expect(unconfirmedFactsOf(withAspects.nodes.find(n => n.id === 'ledger')!, 'block')).toEqual([])
  })
})
