import { beforeAll, describe, expect, it } from 'vitest'
import type { Model } from '../model/types.ts'
import { loadReportingReroute, reportingRerouteProposal } from '../io/exampleProposal.ts'
import { applyPatch } from '../io/proposal.ts'
import { previewDelta } from './previewDelta.ts'

/*
 * The canvas draws a proposal as ghosts from the difference between the drawing and its checked
 * draft. The shipped "Reporting reroute" example is the case: its proposal removes Reporting's read
 * of the Payments database, adds the Payment events queue and adds the two connections through it.
 * The same reroute written as an update of the connection's `from` must read the same on the canvas.
 */

const NOTHING = { addedNodes: [], removedNodes: [], addedEdges: [], removedEdges: [], retargeted: [] }

describe('the delta between a drawing and its checked draft', () => {
  let base: Model
  beforeAll(async () => {
    base = await loadReportingReroute()
  })

  it('a removed connection, an added block and two added connections are told apart', () => {
    const checked = applyPatch(base, reportingRerouteProposal.patch)
    // `changedBetween` sorts ids, so the two added connections come in alphabetical order.
    expect(previewDelta(base, checked)).toEqual({
      addedNodes: ['q-payments'],
      removedNodes: [],
      addedEdges: ['e-consume', 'e-publish'],
      removedEdges: ['e-reporting-reads'],
      retargeted: [],
    })
  })

  it('a from/to update is a retarget with before and after, and not in removed or added', () => {
    const checked = applyPatch(base, { patchVersion: 1, operations: [
      { target: 'block', op: 'add', value: { id: 'q-payments', type: 'queue', name: 'Payment events' } },
      { target: 'connection', op: 'update', id: 'e-reporting-reads', changes: { from: 'q-payments' } },
    ] })
    const delta = previewDelta(base, checked)
    expect(delta.retargeted).toHaveLength(1)
    expect(delta.retargeted[0]).toMatchObject({ id: 'e-reporting-reads', before: { from: 'svc-reporting', to: 'db-payments' }, after: { from: 'q-payments', to: 'db-payments' } })
    // Both routes are the connections themselves, so the canvas draws what the drawing holds and what Accept would write.
    expect(delta.retargeted[0]?.before).toBe(base.edges.find((edge) => edge.id === 'e-reporting-reads'))
    expect(delta.retargeted[0]?.after).toBe(checked.edges.find((edge) => edge.id === 'e-reporting-reads'))
    expect(delta.removedEdges).toEqual([])
    expect(delta.addedEdges).toEqual([])
    expect(delta.addedNodes).toEqual(['q-payments'])
    expect(delta.removedNodes).toEqual([])
  })

  it('a label or property change on a connection is not a retarget, and the connection is neither added nor removed', () => {
    const checked = applyPatch(base, { patchVersion: 1, operations: [
      { target: 'connection', op: 'update', id: 'e-reporting-reads', changes: { label: 'Statements', props: { timeoutMs: 3000 } } },
    ] })
    expect(previewDelta(base, checked)).toEqual(NOTHING)
  })

  it('a removed block is in removedNodes, and the same drawing gives an empty delta', () => {
    const checked = applyPatch(base, { patchVersion: 1, operations: [
      { target: 'connection', op: 'remove', id: 'e-reporting-reads' },
      { target: 'block', op: 'remove', id: 'svc-reporting' },
    ] })
    expect(previewDelta(base, checked)).toEqual({ ...NOTHING, removedNodes: ['svc-reporting'], removedEdges: ['e-reporting-reads'] })
    expect(previewDelta(base, base)).toEqual(NOTHING)
  })
})
