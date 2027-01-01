import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { previewDelta, type PreviewDelta } from '../canvas/previewDelta.ts'
import { core } from '../packs/core/manifest.ts'
import { loadReportingReroute, reportingRerouteProposal } from '../io/exampleProposal.ts'
import { findingChanges } from '../io/findingChanges.ts'
import { applyPatch } from '../io/proposal.ts'
import type { Flow, Model } from '../model/types.ts'
import { acceptRest, checkedDraft, diagramProposal, draftRevision, handoffProposal, type ProposedChange } from '../io/proposedChange.ts'
import { emptyHistory, sameDiagram } from '../state/history.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { applyDraft } from './applyDraft.ts'
import { acceptGroup, addressedDecisions, couldNotRun, declineGroup, flowsOverRemoved, ghostIds, groupDeclined, hasContent, leftOutPacks, rowTarget, selectedItems, targetTitle, unresolvedDecisionLines, withoutGhosts } from './proposedChange.ts'

const packs = [core]
// The suggestion type can only say `unknown` for a patch's operations; these are the array they are written as.
const reroute = reportingRerouteProposal.patch.operations
if (!Array.isArray(reroute)) throw new Error('The example proposal carries no operations to extend.')
/** The example's reroute with one more operation, a property update that is no part of it, so the plan has an item outside the structural group. */
const patch = {
  patchVersion: 1,
  operations: [...reroute, { target: 'connection', op: 'update', id: 'e-orders-call', changes: { props: { timeoutMs: 4000 } } }],
}
/** The same reroute written as an update of the connection's `from`: Reporting takes from the queue instead of reading the database. */
const retarget = { patchVersion: 1, operations: [
  { target: 'block', op: 'add', value: { id: 'q-payments', type: 'queue', name: 'Payment events' } },
  { target: 'connection', op: 'update', id: 'e-reporting-reads', changes: { from: 'q-payments' } },
] }

/*
 * The proposal panel's pure helpers: which items are selected, declining and accepting an item with its whole structural
 * group, the decisions a change addresses, the packs a draft needs that are not installed, what the preview draws and
 * leaves in the selection, and the two facts Accept rests on: one undo step, and the phone's own edit gate left as it was.
 */

describe('the proposal panel helpers', () => {
  let base: Model
  let plan: ProposedChange
  /** The reroute's four items, and the one item beside it. */
  let structural: number[]
  let alone: number[]
  let retargetChecked: Model
  /** The same reroute as a plan: the queue added, and the Reporting read retargeted to it. */
  let retargetPlan: ProposedChange
  /** What the canvas draws for each plan when every item is selected. */
  let rerouteDelta: PreviewDelta
  let retargetDelta: PreviewDelta

  beforeAll(async () => {
    base = await loadReportingReroute()
    const revision = await draftRevision(base)
    plan = await handoffProposal(base, { baseRevision: revision, proposal: patch })
    structural = plan.items.flatMap((item, index) => (item.group !== undefined ? [index] : []))
    alone = plan.items.flatMap((item, index) => (item.group !== undefined ? [] : [index]))
    retargetChecked = applyPatch(base, retarget)
    retargetPlan = await handoffProposal(base, { baseRevision: revision, proposal: retarget })
    rerouteDelta = previewDelta(base, await checkedDraft(plan, new Set(plan.items.map((_, index) => index)), packs))
    retargetDelta = previewDelta(base, await checkedDraft(retargetPlan, new Set(retargetPlan.items.map((_, index) => index)), packs))
  })
  beforeEach(() => {
    useUi.setState({ viewOnly: false, previewLock: false, staleTab: null })
    useDiagram.setState({ gesture: null })
  })
  afterEach(() => {
    useUi.setState({ viewOnly: false, previewLock: false })
  })

  it('acceptRest never selects a timeout update grouped with a database write reassignment that introduces a violation', async () => {
    const withOrders: Model = {
      ...base,
      edges: base.edges.map((e) => (e.id === 'e-payments-writes' ? { ...e, props: { ...e.props, timeoutMs: 500 } } : e)),
    }
    const reassigned: Model = {
      ...withOrders,
      edges: withOrders.edges.map((e) => (e.id === 'e-payments-writes' ? { ...e, from: 'svc-orders', props: { ...e.props, timeoutMs: 550 } } : e)),
    }
    const historyPlan = diagramProposal(withOrders, reassigned, 'Earlier')
    expect(historyPlan.items.length).toBe(2)
    expect(historyPlan.items[0]!.group).toBeDefined()
    expect(historyPlan.items[0]!.group).toBe(historyPlan.items[1]!.group)
    expect([...await acceptRest(historyPlan, new Set(), new Set(), packs)]).toEqual([])
  })

  it('declineGroup declines every structural item together and nothing else', () => {
    // The plan lists a connection's update before its removal, so the group is read from `group`, never from position.
    expect(structural).toEqual([0, 1, 2, 4])
    expect(alone).toEqual([3])
    const all = new Set(plan.items.map((_, index) => index))
    const next = declineGroup(all, new Set(), plan, structural[1]!)
    expect([...next.rejected].sort()).toEqual(structural)
    expect([...next.accepted]).toEqual(alone)
  })

  it('acceptGroup restores a whole group', () => {
    const all = new Set(plan.items.map((_, index) => index))
    const declined = declineGroup(all, new Set(), plan, structural[2]!)
    const next = acceptGroup(declined.accepted, declined.rejected, plan, structural[1]!)
    expect([...next.accepted].sort()).toEqual([...all].sort())
    expect([...next.rejected]).toEqual([])
  })

  it('an item outside the group is declined and accepted alone', () => {
    const all = new Set(plan.items.map((_, index) => index))
    const declined = declineGroup(all, new Set(), plan, alone[0]!)
    expect([...declined.rejected]).toEqual(alone)
    expect([...declined.accepted].sort()).toEqual(structural)
    const next = acceptGroup(declined.accepted, declined.rejected, plan, alone[0]!)
    expect([...next.rejected]).toEqual([])
    expect([...next.accepted].sort()).toEqual([...all].sort())
  })

  it('what goes together is read from the item\'s group, whatever its operation', () => {
    const item = { label: 'a', detail: '', unverified: false }
    const grouped: ProposedChange = {
      base, source: 'test',
      items: [{ ...item, group: 'rename' }, { ...item, group: 'rename' }, item],
      // The shape of a deployed plan's operations, which are no patch operations.
      operations: [{ kind: 'update', id: 'x', needs: [] }, { kind: 'update', id: 'y', needs: [] }, { kind: 'remove', id: 'z', needs: [] }],
      build: () => base,
    }
    const next = declineGroup(new Set([0, 1, 2]), new Set(), grouped, 0)
    expect([...next.rejected]).toEqual([0, 1])
    expect([...next.accepted]).toEqual([2])
  })

  it('the sets given are left as they were', () => {
    const accepted = new Set([0, 1])
    const rejected = new Set([2])
    declineGroup(accepted, rejected, plan, structural[0]!)
    acceptGroup(accepted, rejected, plan, structural[3]!)
    expect([...accepted]).toEqual([0, 1])
    expect([...rejected]).toEqual([2])
  })

  it('addressedDecisions pairs each settled violated finding with its decision', () => {
    const changes = findingChanges(base, plan.build(new Set(structural)), packs)
    const pairs = addressedDecisions(base, changes)
    expect(pairs.map(p => p.decision.id)).toEqual(['d1'])
    expect(pairs[0]?.finding).toMatchObject({ ruleId: 'core-decision-database-access', outcome: 'violated', decisionBinding: { decisionId: 'd1' } })
    expect(pairs[0]?.decision.statement).toBe('Only Payments may directly access Payments DB')
  })

  it('addressedDecisions leaves out a decision left unresolved when every connection to the database is removed', () => {
    const changes = findingChanges(base, plan.build(new Set(structural)), packs)
    const noDbAccess: Model = { ...base, edges: [] }
    expect(addressedDecisions(base, changes, noDbAccess, packs)).toEqual([])
    expect(unresolvedDecisionLines(noDbAccess, packs)).toEqual([
      'unresolved decision check: decision d1 · No connection reaches straight into the database, so there is nothing to check yet.',
    ])
    expect(unresolvedDecisionLines(plan.build(new Set(structural)), packs)).toEqual([])
  })

  it('addressedDecisions leaves out a finding whose decision the drawing does not hold', () => {
    const changes = findingChanges(base, plan.build(new Set(structural)), packs)
    expect(changes.settled.some(f => f.outcome === 'violated')).toBe(true)
    const other = { ...base, decisions: [{ ...base.decisions![0]!, id: 'd-other' }] }
    expect(addressedDecisions(other, changes)).toEqual([])
    const absent: Model = { ...base }
    delete absent.decisions
    expect(addressedDecisions(absent, changes)).toEqual([])
  })

  it('when the group is declined, the violation is not settled on what remains', () => {
    expect(findingChanges(base, plan.build(new Set(alone)), packs).settled.some(f => f.outcome === 'violated')).toBe(false)
  })

  it('leftOutPacks names the packs a draft lists that this copy cannot run; the example needs none', () => {
    expect(leftOutPacks(retargetChecked)).toEqual([])
    expect(leftOutPacks({ ...retargetChecked, packs: [...retargetChecked.packs, { id: 'not-installed' }] })).toEqual(['not-installed'])
  })

  it('couldNotRun says what was not asked in words, and nothing when everything ran', () => {
    expect(couldNotRun(0, [])).toBeNull()
    expect(couldNotRun(1, [])).toBe('1 check on a value nobody has confirmed')
    expect(couldNotRun(2, ['reporting'])).toBe('2 checks on values nobody has confirmed and the reporting pack, which this copy of the app cannot run')
    expect(couldNotRun(0, ['reporting'])).toBe('the reporting pack, which this copy of the app cannot run')
  })

  it('the delta is computed from review.draft, which is the validated current selection — never from an empty accepted set', async () => {
    // initial state: accepted empty, rejected empty → selected = all non-optional items → draft contains the queue
    const selected = selectedItems(plan, new Set(), new Set())
    expect([...selected]).toEqual([0, 1, 2, 3, 4])
    const draft = await checkedDraft(plan, selected, packs)
    expect(previewDelta(plan.base, draft).addedNodes).toEqual(['q-payments'])
    // What the empty accepted set builds is the drawing itself: nothing would stand beside it.
    expect(previewDelta(plan.base, await checkedDraft(plan, new Set(), packs))).toEqual({ addedNodes: [], removedNodes: [], addedEdges: [], removedEdges: [], retargeted: [] })
  })

  it('selectedItems takes what was accepted once anything was, and leaves out what was rejected', () => {
    expect([...selectedItems(plan, new Set([3]), new Set())]).toEqual([3])
    const declined = declineGroup(new Set(), new Set(), plan, structural[0]!)
    expect([...selectedItems(plan, declined.accepted, declined.rejected)].sort()).toEqual(alone)
  })

  it('ghostIds names what only the preview draws: the added blocks and connections, and the new route of each retargeted connection', () => {
    expect([...ghostIds(rerouteDelta)].sort()).toEqual(['e-consume', 'e-publish', 'q-payments'])
    expect([...ghostIds(retargetDelta)].sort()).toEqual(['e-reporting-reads::proposed', 'q-payments'])
    expect(ghostIds(null).size).toBe(0)
  })

  it('hasContent says whether a delta has anything to draw: nothing for an empty one or none at all, something for each list with one thing in it', async () => {
    const empty: PreviewDelta = { addedNodes: [], removedNodes: [], addedEdges: [], removedEdges: [], retargeted: [] }
    expect(hasContent(null)).toBe(false)
    expect(hasContent(empty)).toBe(false)
    for (const key of ['addedNodes', 'removedNodes', 'addedEdges', 'removedEdges'] as const) {
      expect(hasContent({ ...empty, [key]: ['one'] })).toBe(true)
    }
    expect(hasContent({ ...empty, retargeted: retargetDelta.retargeted })).toBe(true)
    // Every item of the example is one group: with all of it declined the draft is the drawing itself, and there is nothing to draw or lock.
    expect(hasContent(previewDelta(plan.base, await checkedDraft(plan, new Set(), packs)))).toBe(false)
    expect(hasContent(rerouteDelta)).toBe(true)
  })

  it('withoutGhosts keeps the real picks, takes out every ghost, and leaves the selection alone when it holds none', () => {
    const picked = { nodes: ['svc-payments', 'q-payments'], edges: ['e-orders-call', 'e-consume', 'e-reporting-reads::proposed'] }
    expect(withoutGhosts(picked, ghostIds(rerouteDelta))).toEqual({ nodes: ['svc-payments'], edges: ['e-orders-call'] })
    expect(withoutGhosts({ nodes: ['svc-payments'], edges: ['e-reporting-reads'] }, ghostIds(rerouteDelta))).toBeNull()
    // A route drawn as "::proposed" is a ghost whatever the delta says, as when the store has already forgotten it.
    expect(withoutGhosts({ nodes: [], edges: ['e-reporting-reads::proposed'] }, ghostIds(null))).toEqual({ nodes: [], edges: [] })
  })

  it('rowTarget marks the element a row is about: an addition by its own id, a retargeted connection by its new route, and what goes by its real one', () => {
    expect(rowTarget(plan, 0, rerouteDelta)).toEqual({ kind: 'nodes', id: 'q-payments' })
    expect(rowTarget(plan, 1, rerouteDelta)).toEqual({ kind: 'edges', id: 'e-consume' })
    expect(rowTarget(plan, 4, rerouteDelta)).toEqual({ kind: 'edges', id: 'e-reporting-reads' })
    expect(rowTarget(plan, 3, rerouteDelta)).toEqual({ kind: 'edges', id: 'e-orders-call' })
    expect(rowTarget(retargetPlan, 1, retargetDelta)).toEqual({ kind: 'edges', id: 'e-reporting-reads::proposed' })
    // With no preview on, the row marks the connection where it is.
    expect(rowTarget(retargetPlan, 1, null)).toEqual({ kind: 'edges', id: 'e-reporting-reads' })
  })

  it('rowTarget offers no way to the canvas for what it is not drawing: an addition while its proposal is not previewed, or an operation on anything but a block or a connection', () => {
    // An addition is on the canvas only as a ghost; a removal and an update are the drawing's own, whoever is drawing.
    expect(rowTarget(plan, 0, null)).toBeNull()
    expect(rowTarget(plan, 1, null)).toBeNull()
    expect(rowTarget(plan, 4, null)).toEqual({ kind: 'edges', id: 'e-reporting-reads' })
    expect(rowTarget(plan, 3, null)).toEqual({ kind: 'edges', id: 'e-orders-call' })
    // The shape of an operation on something else, whatever pack or route brings it.
    const noted = { ...plan, operations: [{ target: 'note', op: 'add', value: { id: 'n1' } }, ...plan.operations.slice(1)] }
    expect(rowTarget(noted, 0, rerouteDelta)).toBeNull()
    expect(rowTarget(plan, plan.items.length, rerouteDelta)).toBeNull()
  })

  it('groupDeclined holds once no item of a group is selected, and not while the group stands or the plan has no group', () => {
    expect(groupDeclined(plan, new Set(structural))).toBe(false)
    expect(groupDeclined(plan, new Set(alone))).toBe(true)
    expect(groupDeclined(plan, new Set())).toBe(true)
    const loose = { ...plan, items: plan.items.map((item) => ({ ...item, group: undefined })) }
    expect(groupDeclined(loose, new Set())).toBe(false)
  })

  it('targetTitle says what a finding is about: a connection by its label or by where it goes, a block by its name', () => {
    expect(targetTitle(base, 'e-reporting-reads')).toBe('Statements straight from the charge records')
    const bare = { ...base, edges: base.edges.map((edge) => (edge.id === 'e-reporting-reads' ? { ...edge, label: '' } : edge)) }
    expect(targetTitle(bare, 'e-reporting-reads')).toBe('Reporting → Payments DB')
    expect(targetTitle(base, 'svc-payments')).toBe('Payments')
    expect(targetTitle(retargetChecked, 'q-payments')).toBe('Payment events')
    expect(targetTitle(base, 'nothing-here')).toBe('nothing-here')
  })

  it('flowsOverRemoved names the flows with a step on a connection the selection takes away, and none when every step travels another', () => {
    const report: Flow = { id: 'f-report', name: 'Report', steps: [{ id: 's1', type: 'message', caption: 'Read the charge records', edge: 'e-reporting-reads' }] }
    const order: Flow = { id: 'f-order', name: 'Order', steps: [{ id: 's2', type: 'message', caption: 'Create a charge', edge: 'e-orders-call' }] }
    const flows = { ...base, flows: [report, order] }
    expect(flowsOverRemoved(flows, ['e-reporting-reads']).map((flow) => flow.id)).toEqual(['f-report'])
    expect(flowsOverRemoved(flows, ['e-payments-writes'])).toEqual([])
  })

  it('accepting a retarget through applyDraft is one history entry, and one undo restores it', () => {
    useDiagram.setState({ model: base, history: emptyHistory() })
    expect(applyDraft(base, retargetChecked)).toBeNull()
    expect(useDiagram.getState().model.edges.find((edge) => edge.id === 'e-reporting-reads')?.from).toBe('q-payments')
    expect(useDiagram.getState().history.past).toHaveLength(1)
    useDiagram.getState().undo()
    expect(sameDiagram(useDiagram.getState().model, base)).toBe(true)
  })

  it('commitDraft refuses while viewOnly is set, whatever previewLock is — the phone rule is unchanged', () => {
    useUi.getState().setPreviewLock(true)
    useDiagram.setState({ model: base, history: emptyHistory() })
    useUi.setState({ viewOnly: true })
    expect(useDiagram.getState().commitDraft(base, retargetChecked)).toBe(false)
    expect(useDiagram.getState().model).toBe(base)
    useUi.setState({ viewOnly: false })
    // Accept runs with the preview still locked, and leaves the lock for the panel to clear.
    expect(useDiagram.getState().commitDraft(base, retargetChecked)).toBe(true)
    expect(useUi.getState().previewLock).toBe(true)
    useUi.getState().setPreviewLock(false)
  })
})
