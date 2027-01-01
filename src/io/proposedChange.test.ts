import { describe, expect, it } from 'vitest'
import type { Model } from '../model/types.ts'
import { updateConnection } from '../model/ops.ts'
import { core } from '../packs/core/manifest.ts'
import { mergeFindings, runRules } from '../rules/engine.ts'
import { node, model, edge } from '../testing/fixtures.ts'
import { laterTargetOf } from './lostRetryEvidence.ts'
import { loadReportingReroute, reportingRerouteProposal } from './exampleProposal.ts'
import { acceptRest, allItems, addedBlockerWords, checkedDraft, consequences, diagramProposal, draftRevision, handoffProposal, matchKeyOf, matchedFindings, newBlockerWords, occurrenceWords, riskWords, type ProposedChange } from './proposedChange.ts'
import { deployedProposal } from './deployed/proposal.ts'
import { diffDeployed } from './deployed/diff.ts'

const packs = [core]
const base = model([node('api', 'service', { instances: 2 }), node('db', 'database')])
const rename = { target: 'block', op: 'update', id: 'api', changes: { name: 'Orders' } }
const replicas = { target: 'block', op: 'update', id: 'db', changes: { props: { replicas: 2 } } }
const task = (operations: unknown[], baseRevision = 'snapshot') => ({ baseRevision, proposal: { patchVersion: 1, operations } })
const retries = (a: number, b: number) => model(['a', 'b', 'c'].map(id => node(id, 'service', { instances: 2 })), [
  edge('a', 'b', { call: 'sync', retries: a }, 'e1'), edge('b', 'c', { call: 'sync', retries: b }, 'e2'),
])

describe('proposals against a frozen local draft', () => {
  it('keeps a cleared timeout investigation when the only proposal edit is a block rename', async () => {
    const reviewHistory = [{ state: 'assumed' as const, note: 'Check provider', by: 'Sam', at: '2026-01-02' }]
    const timeoutMs = { origin: 'human' as const, certainty: 'assumed' as const, reviewHistory }
    const original = model(base.nodes, [{ ...edge('api', 'db', { timeoutMs: 500 }, 'e1'), evidence: { timeoutMs } }])
    const cleared = updateConnection(original, 'e1', {}, ['timeoutMs'])
    const plan = await handoffProposal(cleared, task([rename]), { model: cleared, value: 'snapshot' })
    const next = await checkedDraft(plan, allItems(plan), packs)
    expect(next.nodes[0]!.name).toBe('Orders')
    expect(next.edges[0]!.evidence?.timeoutMs).toEqual({ ...timeoutMs, certainty: 'unknown' })
  })

  it.each([
    { edit: { changes: { props: { timeoutMs: 750 } } }, certainty: 'assumed' },
    { edit: { removeProps: ['timeoutMs'] }, certainty: 'unknown' },
  ])('reopens a proposed timeout edit as $certainty without losing history', async ({ edit, certainty }) => {
    const reviewHistory = [{ state: 'verified' as const, source: 'Contract', by: 'Sam', at: '2026-01-02' }]
    const timeoutMs = { origin: 'human' as const, certainty: 'verified' as const, confirmedBy: 'Sam', reviewHistory }
    const original = model(base.nodes, [{ ...edge('api', 'db', { timeoutMs: 500 }, 'e1'), evidence: { timeoutMs } }])
    const operation = { target: 'connection', op: 'update', id: 'e1', ...edit }
    const plan = await handoffProposal(original, task([operation]), { model: original, value: 'snapshot' })
    const next = await checkedDraft(plan, allItems(plan), packs)
    expect(next.edges[0]!.evidence?.timeoutMs).toEqual({ origin: 'generated', tool: 'agent proposal', certainty, reviewHistory })
  })

  it('binds a browser grant to the actual model', async () => {
    await expect(handoffProposal({ ...base }, task([rename]), { model: base, value: 'snapshot' })).rejects.toThrow('Stale')
  })

  it('retains inferred facts on added blocks and actually removes discarded fields', () => {
    const old = model([{ ...node('api', 'service'), notes: 'Old note' }])
    const other = model([node('api', 'service'), {
      ...node('db', 'database', { replicas: 3 }), evidence: { replicas: { origin: 'inferred', tool: 'private source' } },
    }])
    const plan = diagramProposal(old, other, 'Next')
    const next = plan.build(allItems(plan))
    expect(Object.hasOwn(next.nodes[0]!, 'notes')).toBe(false)
    expect(next.nodes[1]?.evidence?.replicas).toEqual({ origin: 'inferred', tool: 'compared diagram' })
  })

  it('checks the exported bytes and rejects a stale task before applying anything', async () => {
    const revision = await draftRevision(base)
    expect(revision).toMatch(/^sha256:[a-f0-9]{64}$/)
    const valid = await handoffProposal(base, task([rename, replicas], revision))
    await expect(handoffProposal({ ...base, dismissed: ['changed'] }, task([rename], revision))).rejects.toThrow('Stale')
    expect(valid.items).toHaveLength(2)
    const partial = await checkedDraft(valid, new Set([0]), packs)
    expect(partial.nodes[0]).toMatchObject({ name: 'Orders', evidence: { '': { origin: 'generated' } } })
    expect(partial.nodes[1]).toEqual(base.nodes[1])
    expect(base.nodes[0]!.name).toBe('api')
    expect(await acceptRest(valid, new Set(), new Set(), packs)).toEqual(new Set())
  })

  it.each([
    { ...replicas, changes: { policyRecords: [] } },
    { ...replicas, changes: { evidence: { '': { confirmed: true } } } },
    { ...replicas, id: 'api' },
    { ...replicas, changes: { id: 'new' } },
    { ...replicas, ignored: true },
    { op: 'add', target: 'block', value: { id: 'tmp', type: 'service', name: 'Tmp', evidence: {} } },
    { op: 'add', target: 'connection', value: { id: 'new', from: 'api', to: 'missing' } },
  ])('rejects the entire task for a bad second operation %o', async bad => {
    await expect(handoffProposal(base, task([rename, bad]), { model: base, value: 'snapshot' })).rejects.toThrow()
    expect(base.nodes[0]!.name).toBe('api')
  })

  it('validates the selected subset again when a required block was rejected', async () => {
    const plan = await handoffProposal(base, task([
      { target: 'block', op: 'add', value: node('new', 'service') },
      { target: 'connection', op: 'add', value: edge('new', 'db') },
    ]), { model: base, value: 'snapshot' })
    expect((await checkedDraft(plan, allItems(plan), packs)).layout.new).toBeDefined()
    await expect(checkedDraft(plan, new Set([1]), packs)).rejects.toThrow('not a block')
  })

  it('skips removed properties, uncertain values, rejected items and structural changes', async () => {
    const other = model([{ ...node('api', 'service'), name: 'Orders' },
      { ...node('db', 'database', { replicas: 3 }), evidence: { replicas: { origin: 'inferred' } } },
      node('store', 'database')])
    const plan = diagramProposal(base, other, 'Next')
    const names = plan.items.map(item => item.label)
    const index = names.indexOf('api · name')
    expect(index).toBeGreaterThan(-1)
    expect(await acceptRest(plan, new Set(), new Set(), packs)).toEqual(new Set([index]))
    expect(await acceptRest(plan, new Set(), new Set([index]), packs)).toEqual(new Set())
  })

  it('measures worse retry amplification and new invariants even when dismissed', async () => {
    const original = { ...retries(2, 2), dismissed: ['core-retry-amplification:e2'] }
    const next = retries(3, 2)
    expect(consequences(original, next, packs).worsened).toBeGreaterThan(0)
    expect(consequences(retries(0, 2), next, packs).added).toBeGreaterThan(0)
    expect(await acceptRest(diagramProposal(original, next, 'Copy'), new Set(), new Set(), packs)).toEqual(new Set())
  })

  it('detects the blocker produced by two changes together', async () => {
    const before = retries(0, 0)
    const plan = diagramProposal(before, retries(2, 2), 'Copy')
    const selected = await acceptRest(plan, new Set(), new Set(), packs)
    expect(selected.size).toBe(1)
    const draft = await checkedDraft(plan, selected, packs)
    expect(consequences(before, draft, packs).added).toBe(0)
  })

  it('accounts a retry finding to the same connection numbered afresh, and only a retry finding', () => {
    const base = retries(2, 2)
    // The same two lines as an import numbers them again, with the inner count raised.
    const next = model(base.nodes, [edge('a', 'b', { call: 'sync', retries: 2 }, 'x1'), edge('b', 'c', { call: 'sync', retries: 3 }, 'x2')])
    const asked = (m: Model) => runRules(m, packs, { includeDismissed: true })
    const { added, worsened } = matchedFindings(asked(base), asked(next), matchKeyOf, laterTargetOf(base, next))
    // The amplification is about b → c however it is numbered: the same finding, with more calls behind it.
    expect(worsened.map(f => [f.ruleId, f.targetId])).toEqual([['core-retry-amplification', 'x2']])
    // Other rules keep their own id semantics, so they are asked anew of the renumbered lines.
    expect(added.map(f => f.ruleId)).toContain('core-retry-without-breaker')
    expect(added.filter(f => f.ruleId === 'core-retry-amplification')).toEqual([])
    expect(consequences(base, next, packs)).toMatchObject({ added: 0, worsened: 1 })
  })

  it('uses the deployment matcher and preserves the environment when accepting one value', async () => {
    const file = model([node('api', 'service', { instances: 5 })])
    const plan = deployedProposal(base, diffDeployed(base, file, packs), packs, 'compose:prod', 'compose.yml')
    const chosen = await acceptRest(plan, new Set(), new Set(), packs)
    const draft = await checkedDraft(plan, chosen, packs)
    expect(draft.nodes[0]!.props.instances).toBe(5)
    expect(draft.nodes[1]).toEqual(base.nodes[1])
    expect(draft.deployed?.scope).toBe('compose:prod')
  })
})

/*
 * What a proposal costs, counted the way the review counts: findings of one rule that read the same
 * are one question, however many blocks and connections carry it (#1403). The review sidebar says one
 * unverified blocker in three places, so the proposal summary must not say three new blockers, and a
 * question the base already asks gains places, not another blocker.
 */

describe('blocker counts and places a proposal summary gives', () => {
  it('counts the Reporting reroute as one new unverified blocker in three places, as the review groups them', async () => {
    const example = await loadReportingReroute()
    const plan = await handoffProposal(example, { baseRevision: await draftRevision(example), proposal: reportingRerouteProposal.patch })
    const draft = await checkedDraft(plan, allItems(plan), packs)
    // The review's own grouping: one card with three places, where the base asked none of it.
    const cards = mergeFindings(runRules(draft, packs, { includeDismissed: true }).filter(f => f.kind === 'invariant'))
    expect(cards.map(card => card.findings.length)).toEqual([3])
    expect(consequences(example, draft, packs)).toMatchObject({
      settled: 2, added: 1, addedPlaces: 3, addedUnverified: 1, occurrences: 0, worsened: 0,
    })
  })

  it('counts a new occurrence of a question the base already asks as a place, not another blocker', () => {
    const guessed = { origin: 'inferred' as const, tool: 'example' }
    const base = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [
      { ...edge('a', 'b', {}, 'e1'), evidence: { '': guessed } },
    ])
    const next = model(base.nodes, [
      { ...edge('a', 'b', {}, 'e1'), evidence: { '': guessed } },
      { ...edge('b', 'c', {}, 'e2'), evidence: { '': guessed } },
    ])
    expect(consequences(base, next, packs)).toMatchObject({ added: 0, addedPlaces: 0, occurrences: 1, worsened: 0 })
  })

  it('keeps different rules and outcomes on different blockers, whatever carries them', () => {
    const before = model([node('a', 'service'), node('b', 'service'), node('c', 'service')])
    const next = model([...before.nodes, { ...node('store', 'database', { replicas: 3 }), evidence: { replicas: { origin: 'inferred', tool: 'example' } } }], [
      edge('a', 'b', { call: 'sync', retries: 3 }, 'e1'), edge('b', 'c', { call: 'sync', retries: 2 }, 'e2'),
    ])
    // A proven amplification and an unconfirmed value: two questions by the review's grouping, one of them unverified.
    const cards = mergeFindings(runRules(next, packs, { includeDismissed: true }).filter(f => f.kind === 'invariant'))
    expect(cards.map(card => [card.ruleId, card.outcome])).toEqual(expect.arrayContaining([
      ['core-retry-amplification', 'violated'], ['core-unconfirmed-evidence', 'unverified'],
    ]))
    expect(consequences(before, next, packs)).toMatchObject({ added: 2, addedPlaces: 2, addedUnverified: 1, occurrences: 0 })
  })

  it('keeps an added occurrence of an existing question out of the automatic selection', async () => {
    const guessed = { origin: 'inferred' as const, tool: 'example' }
    const base = model([node('a', 'service'), node('b', 'service'), node('c', 'service')], [
      { ...edge('a', 'b', {}, 'e1'), evidence: { '': guessed } },
    ])
    const draft = model(base.nodes, [base.edges[0]!, { ...edge('b', 'c', {}, 'e2'), evidence: { '': guessed } }])
    // The item flags and the structural group are the first lines of defence; this plan has neither, so
    // the risk check itself is what refuses the edit: a proposal whose row reads as plain must still
    // stop at a new place of a question the base already asks, instead of taking it in with the rest.
    const plan: ProposedChange = {
      base, source: 'Test', operations: [],
      items: [{ label: 'Add the guessed connection', detail: '', unverified: false, manual: false }],
      build: selected => (selected.has(0) ? draft : base),
    }
    expect(await acceptRest(plan, new Set(), new Set(), packs)).toEqual(new Set())
  })

  it('words the new blockers as the review counts them: distinct questions, places and outcome', () => {
    expect(newBlockerWords({ added: 1, addedPlaces: 3, addedUnverified: 1, occurrences: 0 })).toBe('1 new unverified blocker in 3 places')
    expect(newBlockerWords({ added: 2, addedPlaces: 2, addedUnverified: 0, occurrences: 0 })).toBe('2 new blockers')
    expect(newBlockerWords({ added: 2, addedPlaces: 4, addedUnverified: 1, occurrences: 0 })).toBe('2 new blockers (1 unverified) in 4 places')
    expect(newBlockerWords({ added: 0, addedPlaces: 0, addedUnverified: 0, occurrences: 0 })).toBe('')
    expect(newBlockerWords({ added: 0, addedPlaces: 0, addedUnverified: 0, occurrences: 2 })).toBe('2 more places on existing blockers')
    expect(addedBlockerWords({ added: 2, addedPlaces: 2, addedUnverified: 1 }, 'blocking question')).toBe('2 blocking questions (1 unverified)')
    expect(addedBlockerWords({ added: 1, addedPlaces: 3, addedUnverified: 1 }, 'blocking question')).toBe('1 unverified blocking question in 3 places')
    expect(addedBlockerWords({ added: 0, addedPlaces: 0, addedUnverified: 0 })).toBe('')
    expect(occurrenceWords(1)).toBe('1 more place on an existing blocker')
    expect(occurrenceWords(3)).toBe('3 more places on existing blockers')
    expect(occurrenceWords(0)).toBe('')
  })

  // The hosted proposal preview said "0 worsened · 0 checks lost coverage" where the editor's said nothing,
  // and "worsened" where the editor said "worse": one summary line for both.
  it('words the counts after the blockers the same way in both previews, and says nothing of a zero', () => {
    expect(riskWords({ worsened: 0, unverified: 0 }, 0)).toBe('')
    expect(riskWords({ worsened: 2, unverified: 1 }, 0)).toBe('2 worse · 1 check lost coverage')
    expect(riskWords({ worsened: 0, unverified: 0 }, 1)).toBe('1 unresolved assumption')
    expect(riskWords({ worsened: 0, unverified: 3 }, 2)).toBe('2 unresolved assumptions · 3 checks lost coverage')
    expect(riskWords({ worsened: 1, unverified: 1 }, 1)).toBe('1 worse · 1 unresolved assumption · 1 check lost coverage')
  })
})
