import { beforeEach, describe, expect, it } from 'vitest'
import { overlapsOf } from '../model/overlaps.ts'
import { moveBlocks } from '../model/ops.ts'
import { core } from '../packs/core/manifest.ts'
import { runRules } from '../rules/engine.ts'
import { createDiagramsState, useDiagrams, useDiagramStorage } from '../state/diagrams.ts'
import { openExampleLink } from '../state/examples.ts'
import { createInitialState, useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { useUndoStorage } from '../state/undoKeeper.ts'
import { drawingIds, drawingText, titleOf } from './drawings.ts'
import { REPORTING_REROUTE_EXAMPLE, exampleProposalFor, isReportingRerouteExample, loadReportingReroute, reportingRerouteProposal } from './exampleProposal.ts'
import { findingChanges } from './findingChanges.ts'
import { allItems, checkedDraft, draftRevision, handoffProposal } from './proposedChange.ts'
import { UNTITLED_DIAGRAM } from './storage.ts'
import type { StorageLike } from './storage.ts'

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
    const groups = plan.items.map(item => item.group).filter((group): group is string => group !== undefined)
    expect(groups).toHaveLength(4)
    expect(new Set(groups).size).toBe(1)
  })

  it('exampleProposalFor is offered only on the untouched example', async () => {
    const example = await loadReportingReroute()
    expect((await exampleProposalFor(example))?.baseRevision).toBe(await draftRevision(example))
    expect(await exampleProposalFor(moveBlocks(example, [{ id: 'svc-payments', x: 10, y: 10 }]))).toBeNull()
    expect(await isReportingRerouteExample(example)).toBe(true)
    expect(await isReportingRerouteExample(moveBlocks(example, [{ id: 'svc-payments', x: 10, y: 10 }]))).toBe(false)
  })

  it('is still the example once block sizes are measured into its layout, but not once a block is moved', async () => {
    const example = await loadReportingReroute()
    // Drawing the example settles each block's measured height through `resizeBlock`, and a width set by hand goes the same
    // place: neither is an edit to what the proposal was written against, while a block's place is.
    const measured = { ...example, layout: Object.fromEntries(Object.entries(example.layout).map(([id, at]) => [id, { ...at, w: at.w + 16, h: at.h + 30 }])) }
    expect(JSON.stringify(measured)).not.toBe(JSON.stringify(example))
    expect(await isReportingRerouteExample(measured)).toBe(true)
    expect((await exampleProposalFor(measured))?.baseRevision).toBe(await draftRevision(measured))
    const moved = moveBlocks(measured, [{ id: 'svc-payments', x: 10, y: 10 }])
    expect(await isReportingRerouteExample(moved)).toBe(false)
    expect(await exampleProposalFor(moved)).toBeNull()
  })
})

/*
 * The offer rests on `sameDiagram`, a comparison of the serialized models, key order included. So
 * the model the app holds after it opens the example from a link, through the stores and their
 * readers, must still be the example as it ships, or the one offline entry is never offered.
 */
function memoryStorage(): StorageLike {
  const entries = new Map<string, string>()
  return { getItem: (key) => entries.get(key) ?? null, setItem: (key, value) => void entries.set(key, value), removeItem: (key) => void entries.delete(key) }
}

describe('the example as the app opens it from a link', () => {
  beforeEach(() => {
    useDiagram.setState(createInitialState(), true)
    useDiagrams.setState(createDiagramsState(), true)
    useDiagramStorage(memoryStorage())
    useUndoStorage(memoryStorage())
    useUi.setState({ toasts: [], presenting: null, saved: 'idle' })
  })

  it('is the shipped example whole, so the example proposal is offered on it', async () => {
    // A blank diagram that was never named, so the example opens in place of it, as `?example=reporting-reroute` does.
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    expect(await openExampleLink({ id: REPORTING_REROUTE_EXAMPLE, present: false })).toBe('in place')

    const live = useDiagram.getState().model
    expect(live.nodes.map(node => node.id)).toEqual(['svc-orders', 'svc-payments', 'db-payments', 'svc-reporting'])
    expect(await isReportingRerouteExample(live)).toBe(true)
    expect((await exampleProposalFor(live))?.baseRevision).toBe(await draftRevision(live))
  })

  it('stays the example once the canvas has settled its blocks at the heights it measured, and stops once one is moved', async () => {
    useDiagrams.getState().adopt({ id: 'd1', name: UNTITLED_DIAGRAM, viewport: null, listing: [] })
    await openExampleLink({ id: REPORTING_REROUTE_EXAMPLE, present: false })
    const asShipped = useDiagram.getState().model
    // What the canvas does on its first layout: every block taller than its file says (R28).
    useDiagram.getState().settleBlocks(new Map(asShipped.nodes.map(node => [node.id, 94])))
    const settled = useDiagram.getState().model
    expect(settled.layout['svc-payments']?.h).toBe(94)
    expect(settled.layout['svc-payments']?.x).toBe(asShipped.layout['svc-payments']?.x)
    expect(await isReportingRerouteExample(settled)).toBe(true)
    expect((await exampleProposalFor(settled))?.baseRevision).toBe(await draftRevision(settled))
    useDiagram.getState().edit(current => moveBlocks(current, [{ id: 'svc-reporting', x: 60, y: 20 }]))
    expect(await isReportingRerouteExample(useDiagram.getState().model)).toBe(false)
  })
})
