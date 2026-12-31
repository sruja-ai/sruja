import { describe, expect, it } from 'vitest'
import type { AgentSuggestion } from '../io/agentSuggestion.ts'
import { loadReportingReroute, reportingRerouteProposal } from '../io/exampleProposal.ts'
import { draftRevision, handoffProposal } from '../io/proposedChange.ts'
import { moveBlocks } from '../model/ops.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { planFromExampleProposal, planFromLink, planFromPaste, ownsTurn } from './exploreAlternative.ts'

/*
 * "Explore alternative" on the #1125 marker plans a proposal from one of three places: the linked agent's
 * suggestion, the bundled proposal of the shipped example, or a paste. Each is checked against the drawing as it
 * is now, and none is offered where it does not belong.
 */

const base = model([node('pay', 'service'), node('q', 'queue'), node('rpt', 'service')], [edge('pay', 'q', { interaction: 'sends' }, 'pay-q'), edge('q', 'rpt', { interaction: 'takes' }, 'q-rpt')])
const suggestion: AgentSuggestion = {
  baseRevision: 'sha256:read',
  reason: 'Reports can lag.',
  source: { file: 'docs/examples/reporting-reroute.json' },
  patch: { patchVersion: 1, operations: [{ target: 'connection', op: 'add', value: { id: 'pay-q-again', from: 'pay', to: 'q', props: { interaction: 'sends', retries: 2 } } }] },
}

describe('planFromLink', () => {
  it('is null with no suggestion, or for another diagram', async () => {
    expect(await planFromLink(base, { suggestion: null, base, diagramId: 'd1' }, 'd1')).toBeNull()
    expect(await planFromLink(base, { suggestion, base, diagramId: 'd1' }, 'd2')).toBeNull()
    // Without the drawing the agent read, nothing can be checked, so nothing is planned.
    expect(await planFromLink(base, { suggestion, base: null, diagramId: 'd1' }, 'd1')).toBeNull()
  })

  it('plans the suggestion for the open diagram against the drawing as it is now', async () => {
    const elsewhere = { ...base, nodes: base.nodes.map((one) => (one.id === 'rpt' ? { ...one, name: 'Ledger' } : one)) }
    const plan = await planFromLink(elsewhere, { suggestion, base, diagramId: 'd1' }, 'd1')
    expect(plan?.build(new Set([0])).edges.map((one) => one.id)).toContain('pay-q-again')
    expect(plan?.base).toBe(elsewhere)
    expect(plan?.reason).toBe('Reports can lag.')
    expect(plan?.build(new Set([0])).nodes.find((one) => one.id === 'rpt')?.name).toBe('Ledger')
  })

  it('refuses a suggestion whose touched endpoints changed after the agent read', async () => {
    const renamed = { ...base, nodes: base.nodes.map((one) => (one.id === 'q' ? { ...one, name: 'Ledger events' } : one)) }
    await expect(planFromLink(renamed, { suggestion, base, diagramId: 'd1' }, 'd1')).rejects.toThrow(/changed this part of the diagram/)
  })
})

describe('planFromExampleProposal', () => {
  it('refuses a drawing that is not the exact example', async () => {
    const moved = moveBlocks(await loadReportingReroute(), [{ id: 'svc-payments', x: 10, y: 10 }])
    await expect(planFromExampleProposal(moved, moved)).rejects.toThrow(/Reporting reroute example/)
  })

  it('plans the untouched example with four structural items and the reason', async () => {
    const example = await loadReportingReroute()
    const plan = await planFromExampleProposal(example, example)
    expect(plan.items.filter((i) => i.group === 'structural')).toHaveLength(4)
    expect(plan.reason).toBe(reportingRerouteProposal.reason)
    expect(plan.base).toBe(example)
  })
})

describe('a pasted proposal', () => {
  it('revisionless, is refused by handoffProposal', async () => {
    await expect(handoffProposal(await loadReportingReroute(), { proposal: reportingRerouteProposal.patch })).rejects.toThrow(/baseRevision/)
    await expect(planFromPaste(await loadReportingReroute(), JSON.stringify({ proposal: reportingRerouteProposal.patch }))).rejects.toThrow(/baseRevision/)
  })

  it('carrying the revision of the drawing it was written for is planned against that drawing', async () => {
    const example = await loadReportingReroute()
    const plan = await planFromPaste(example, '```json\n' + JSON.stringify({ baseRevision: await draftRevision(example), proposal: reportingRerouteProposal.patch }) + '\n```')
    expect(plan.items.filter((i) => i.group === 'structural')).toHaveLength(4)
    // A paste says why in nothing the handoff reads, so the panel has no proposer's words to show.
    expect(plan.reason).toBeUndefined()
  })
})

/*
 * Which Ask a suggestion came from. The link's suggestion carries the revision the question was asked against and
 * nothing that names its turn, so an entry that started an Ask tells its own suggestion from another by that revision.
 */
describe('ownsTurn', () => {
  const revision = 'sha256:read'
  const suggestion = { baseRevision: revision }

  it('is true only when the entry started the Ask and the suggestion was made against the revision it was sent with', () => {
    expect(ownsTurn({ baseRevision: revision }, suggestion)).toBe(true)
  })

  it('is false for a turn started elsewhere, as on the agent bar, or when nothing was sent from the entry', () => {
    expect(ownsTurn(null, suggestion)).toBe(false)
  })

  it('is false when the suggestion was made against another revision of the drawing', () => {
    expect(ownsTurn({ baseRevision: 'sha256:earlier' }, suggestion)).toBe(false)
    expect(ownsTurn({ baseRevision: 'sha256:later' }, suggestion)).toBe(false)
  })
})
