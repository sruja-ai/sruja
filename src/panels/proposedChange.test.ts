import { afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { loadReportingReroute, reportingRerouteProposal } from '../io/exampleProposal.ts'
import { findingChanges } from '../io/findingChanges.ts'
import { applyPatch } from '../io/proposal.ts'
import type { Model } from '../model/types.ts'
import { draftRevision, handoffProposal, type ProposedChange } from '../io/proposedChange.ts'
import { emptyHistory, sameDiagram } from '../state/history.ts'
import { useDiagram } from '../state/store.ts'
import { useUi } from '../state/ui.ts'
import { applyDraft } from './applyDraft.ts'
import { acceptGroup, addressedDecisions, declineGroup, leftOutPacks } from './proposedChange.ts'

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
 * The proposal panel's pure helpers: declining and accepting an item with its whole structural
 * group, the decisions a change addresses, the packs a draft needs that are not installed, and the
 * two facts Accept rests on: one undo step, and the phone's own edit gate left as it was.
 */

describe('the proposal panel helpers', () => {
  let base: Model
  let plan: ProposedChange
  /** The reroute's four items, and the one item beside it. */
  let structural: number[]
  let alone: number[]
  let retargetChecked: Model

  beforeAll(async () => {
    base = await loadReportingReroute()
    plan = await handoffProposal(base, { baseRevision: await draftRevision(base), proposal: patch })
    structural = plan.items.flatMap((item, index) => (item.group === 'structural' ? [index] : []))
    alone = plan.items.flatMap((item, index) => (item.group === 'structural' ? [] : [index]))
    retargetChecked = applyPatch(base, retarget)
  })
  beforeEach(() => {
    useUi.setState({ viewOnly: false, previewLock: false, staleTab: null })
    useDiagram.setState({ gesture: null })
  })
  afterEach(() => {
    useUi.setState({ viewOnly: false, previewLock: false })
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
