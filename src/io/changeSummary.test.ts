import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { bindingFor, paymentsDrawing, withBindings } from '../testing/decisionBindingsFixture.ts'
import { addConnection, removeElements, updateBlock } from '../model/ops.ts'
import type { Model } from '../model/types.ts'
import { changeSummaryOf } from './changeSummary.ts'

const base = (): Model =>
  model(
    [
      { ...node('client', 'client'), name: 'Storefront', about: { owner: 'Web team' } },
      { ...node('svc1', 'service'), name: 'Orders API', about: { owner: 'Checkout team' } },
      { ...node('db1', 'database'), name: 'Orders DB' },
    ],
    [edge('client', 'svc1', { interaction: 'call', call: 'sync' }), edge('svc1', 'db1', { interaction: 'read-write' })],
  )

describe('changeSummaryOf (roadmap #175)', () => {
  it('says there is nothing to tell when the drawings stand as each other', () => {
    const m = base()

    expect(changeSummaryOf(m, m, [core])).toContain('No architectural changes')
  })

  it('leads with a removed dependency and its ends, and the teams it could affect', () => {
    const after = removeElements(base(), [], ['svc1->db1'])

    const said = changeSummaryOf(base(), after, [core])

    expect(said).toContain('Orders API no longer reaches Orders DB')
    expect(said).toContain('Checkout team')
  })

  it('names the teams at both ends of a connection that moved', () => {
    const before = base()
    const after = { ...before, edges: before.edges.map((one) => (one.id === 'client->svc1' ? { ...one, to: 'db1' } : one)) }

    const said = changeSummaryOf(before, after, [core])

    expect(said).toContain('Storefront → Orders DB changed, it was Storefront → Orders API')
    expect(said).toMatch(/Could affect .*Checkout team/)
  })

  it('renders without gaps where nobody owns anything', () => {
    const bare = (): Model =>
      model([{ ...node('svc1', 'service'), name: 'Orders API' }, { ...node('db1', 'database'), name: 'Orders DB' }], [edge('svc1', 'db1', { interaction: 'read-write' })])
    const after = updateBlock(bare(), 'svc1', { props: { instances: 4 } })

    const said = changeSummaryOf(bare(), after, [core])

    expect(said).toContain('Orders API')
    expect(said).not.toContain('undefined')
    expect(said).not.toContain('could affect ,')
  })

  it('names a rename once, as a rename', () => {
    const after = updateBlock(base(), 'svc1', { name: 'Checkout API' })

    const said = changeSummaryOf(base(), after, [core])

    expect(said).toContain('Orders API is now Checkout API')
    expect(said).not.toContain('added')
  })

  it('carries decision references only when they are asked for', () => {
    const decided: Model = { ...base(), decisions: [{ id: 'd1', target: 'svc1', statement: 'Keep the API stateless.', link: 'https://example.com/adr/7', status: 'accepted' }] }
    const after = updateBlock(decided, 'svc1', { props: { instances: 4 } })

    expect(changeSummaryOf(decided, after, [core])).not.toContain('adr/7')
    expect(changeSummaryOf(decided, after, [core], { includeDecisions: true })).toContain('Keep the API stateless.')
    expect(changeSummaryOf(decided, after, [core], { includeDecisions: true })).toContain('https://example.com/adr/7')
  })

  it('carries no operational link and no comment words, whatever the drawing says', () => {
    const before: Model = {
      ...base(),
      comments: [{ id: 'c1', target: 'svc1', author: 'Asha', at: '2026-12-13T10:15:00Z', text: 'Internal only, the token is in the vault.' }],
    }
    const after = updateBlock(before, 'svc1', { props: { instances: 4 } })

    const said = changeSummaryOf(before, after, [core])

    expect(said).not.toContain('vault')
    expect(said).not.toContain('https://')
  })

  it('collapses the questions that stand as they were into a count', () => {
    const busy = model([node('db1', 'database')])
    const after = updateBlock(busy, 'db1', { props: { replicas: 3 } })

    const said = changeSummaryOf(busy, after, [core])

    expect(said).toMatch(/as they were/)
  })

  it('escapes the words people typed, and says where the comparison stands', () => {
    const named: Model = model([{ ...node('svc1', 'service'), name: 'Orders <API> | v1' }])
    const after = updateBlock(named, 'svc1', { props: { instances: 2 } })

    const said = changeSummaryOf(named, after, [core])

    expect(said).toContain('Orders \\<API\\> \\| v1')
    expect(said).not.toContain('Orders <API> | v1')
    expect(said).toContain('Compared in this browser')
  })

  it('is the same text for the same drawings, every time', () => {
    const after = updateBlock(base(), 'svc1', { props: { instances: 4 } })

    expect(changeSummaryOf(base(), after, [core])).toBe(changeSummaryOf(base(), after, [core]))
  })

  it('tells what a new dependency reaches, by both ends', () => {
    const grown: Model = { ...base(), nodes: [...base().nodes, { ...node('audit', 'service'), name: 'Audit log' }] }
    const after = addConnection(grown, 'audit', 'db1', [core])

    const said = changeSummaryOf(base(), after, [core])

    expect(said).toContain('Audit log now reaches Orders DB')
  })
})

describe('untrusted content in the summary (whole-branch review)', () => {
  it('a decision link that would not open is left out, however it is dressed up', () => {
    const hostile: Model = {
      ...base(),
      decisions: [{ id: 'd1', target: 'svc1', statement: 'Keep the gateway.', link: '[click here](javascript:alert(document.cookie))', status: 'accepted' }],
    }
    const after = updateBlock(hostile, 'svc1', { props: { instances: 4 } })

    const said = changeSummaryOf(hostile, after, [core], { includeDecisions: true })

    expect(said).toContain('Keep the gateway.')
    expect(said).not.toContain('javascript:')
    expect(said).not.toContain('[click here]')
  })

  it('a safe decision link still travels', () => {
    const decided: Model = { ...base(), decisions: [{ id: 'd1', target: 'svc1', statement: 'Keep the gateway.', link: 'https://example.com/adr/7', status: 'accepted' }] }
    const after = updateBlock(decided, 'svc1', { props: { instances: 4 } })

    expect(changeSummaryOf(decided, after, [core], { includeDecisions: true })).toContain('https://example.com/adr/7')
  })
})

describe('the teams a change could affect (whole-PR review)', () => {
  it('names the teams of the changed connections only, not of every connection in the drawing', () => {
    const before = model(
      [
        { ...node('a', 'service'), name: 'A service', about: { owner: 'Team A' } },
        { ...node('b', 'database'), name: 'B store' },
        { ...node('c', 'service'), name: 'C service', about: { owner: 'Team C' } },
        { ...node('d', 'database'), name: 'D store' },
      ],
      [edge('a', 'b', { interaction: 'read-write' }), edge('c', 'd', { interaction: 'read-write' })],
    )
    const after = removeElements(before, [], ['a->b'])

    const said = changeSummaryOf(before, after, [core])

    expect(said).toContain('Team A')
    expect(said).not.toContain('Team C')
  })
})

describe('where the comparison ran (whole-PR review)', () => {
  it('the command says the command, not the browser', () => {
    const after = updateBlock(base(), 'svc1', { props: { instances: 4 } })

    expect(changeSummaryOf(base(), after, [core], { forCommand: true })).toContain('Compared where the command ran')
    expect(changeSummaryOf(base(), after, [core])).toContain('Compared in this browser')
  })

  it('counts a decision bound to the drawing as a change, not as nothing', () => {
    const drawing = paymentsDrawing()
    const said = changeSummaryOf(drawing, withBindings(drawing, [bindingFor()]), [core])
    expect(said).not.toContain('No architectural changes')
    expect(said).toContain('decision d1 is now checked against the drawing')
  })
})
