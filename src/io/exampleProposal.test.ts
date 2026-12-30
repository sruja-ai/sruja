import { describe, expect, it } from 'vitest'
import { overlapsOf } from '../model/overlaps.ts'
import { moveBlocks } from '../model/ops.ts'
import { core } from '../packs/core/manifest.ts'
import { runRules } from '../rules/engine.ts'
import { drawingIds, drawingText, titleOf } from './drawings.ts'
import { REPORTING_REROUTE_EXAMPLE, exampleProposalFor, isReportingRerouteExample, loadReportingReroute, reportingRerouteProposal } from './exampleProposal.ts'
import { findingChanges } from './findingChanges.ts'
import { allItems, checkedDraft, draftRevision, handoffProposal } from './proposedChange.ts'

const packs = [core]

/*
 * The shipped "Reporting reroute" example carries the #1125 conflict already drawn, and the example
 * proposal beside it is the one input that needs no revision: offered only on the example exactly as
 * it shipped, it lets the whole reroute flow run offline, placement included.
 */

describe('the Reporting reroute example and its proposal', () => {
  it('is reachable by the name of its file, which is what a link and the title are made of', async () => {
    // A feature example beside checkout-incident, served by name and not listed among the evaluation's drawings.
    expect(drawingIds).not.toContain(REPORTING_REROUTE_EXAMPLE)
    expect(await drawingText(REPORTING_REROUTE_EXAMPLE)).not.toBeNull()
    expect(titleOf(REPORTING_REROUTE_EXAMPLE)).toBe('Reporting reroute')
  })

  it('the shipped example asks the database-access violation on Reporting → Payments DB', async () => {
    const example = await loadReportingReroute()
    const violated = runRules(example, packs, {}).filter(f => f.ruleId === 'core-decision-database-access' && f.outcome === 'violated')
    expect(violated).toHaveLength(1)
    expect(violated[0]?.targetId).toBe('e-reporting-reads')
    expect(violated[0]?.decisionBinding).toEqual({ decisionId: 'd1', databaseId: 'db-payments', serviceId: 'svc-payments', callerId: 'svc-reporting' })
    // Four blocks and no queue: the proposal adds it.
    expect(example.nodes.map(node => node.id)).toEqual(['svc-orders', 'svc-payments', 'db-payments', 'svc-reporting'])
    expect(overlapsOf(example)).toEqual([])
  })

  it('the example proposal adds the queue with retries and no idempotent, so the proposed snapshot asks the safe-to-repeat question', async () => {
    const example = await loadReportingReroute()
    const plan = await handoffProposal(example, { baseRevision: await draftRevision(example), proposal: reportingRerouteProposal.patch })
    const draft = await checkedDraft(plan, allItems(plan), packs)
    const changes = findingChanges(example, draft, packs)
    expect(changes.added.map(f => f.ruleId)).toContain('core-retry-not-idempotent')
    expect(changes.settled.some(f => f.ruleId === 'core-decision-database-access' && f.outcome === 'violated')).toBe(true)
    // Payment events sits between Payments and Reporting, on clear ground: the new path, not a column at the right.
    const payments = draft.layout['svc-payments']!
    const queue = draft.layout['q-payments']!
    expect(queue.x).toBe(payments.x)
    expect(queue.y).toBeGreaterThan(payments.y + payments.h)
    expect(queue.y + queue.h).toBeLessThan(draft.layout['svc-reporting']!.y)
    expect(overlapsOf(draft)).toEqual([])
    expect(draft.edges.map(edge => edge.id)).not.toContain('e-reporting-reads')
  })

  it('the proposal is a version 1 patch whose four operations are one structural group, and it carries no revision of its own', async () => {
    expect(reportingRerouteProposal).not.toHaveProperty('baseRevision')
    expect(reportingRerouteProposal.patch.patchVersion).toBe(1)
    const example = await loadReportingReroute()
    const plan = await handoffProposal(example, { baseRevision: await draftRevision(example), proposal: reportingRerouteProposal.patch })
    expect(plan.items.filter(item => item.group === 'structural')).toHaveLength(4)
  })

  it('exampleProposalFor is offered only on the untouched example', async () => {
    const example = await loadReportingReroute()
    expect((await exampleProposalFor(example))?.baseRevision).toBe(await draftRevision(example))
    expect(await exampleProposalFor(moveBlocks(example, [{ id: 'svc-payments', x: 10, y: 10 }]))).toBeNull()
    expect(await isReportingRerouteExample(example)).toBe(true)
    expect(await isReportingRerouteExample(moveBlocks(example, [{ id: 'svc-payments', x: 10, y: 10 }]))).toBe(false)
  })
})
