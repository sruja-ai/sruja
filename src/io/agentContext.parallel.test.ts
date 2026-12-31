import { describe, expect, it } from 'vitest'
import orderSaga from '../../examples/order-saga.json'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import type { Model, Step } from '../model/types.ts'
import { flowAgentContext } from './agentContext.ts'

const packs = [core]
const saga = orderSaga as unknown as Model

const linesOf = (text: string | null) => (text ?? '').split('\n')
/** The entries under one heading, up to the next heading. */
const entriesUnder = (text: string | null, heading: string) => {
  const lines = linesOf(text)
  const after = lines.slice(lines.indexOf(`${heading}:`) + 1)
  const end = after.findIndex(line => !line.startsWith('- '))
  return end === -1 ? after : after.slice(0, end)
}
const steps = 'Steps in order'
const blocks = 'Blocks it touches'
const unknown = 'Unknown — do not guess, ask a person'

describe('parallel work in the copied order saga', () => {
  it('says the refund goes to the gateway while the payment service records it', () => {
    const said = entriesUnder(flowAgentContext(saga, packs, 'flow-out-of-stock'), steps)
    const main = said.findIndex(line => line.includes('The payment service refunds through the gateway'))
    expect(said[main + 1]).toBe('- at the same time as the step above, message: The refund goes to the gateway. — Payment service -> Payment gateway (Refund)')
    expect(said[main + 2]).toContain('- process: The saga marks the order failed')
    // The variant leaves the happy path after its seventh step.
    expect(said.join('\n')).not.toContain('The courier is booked.')
  })

  it('says the courier booking and the email, and lists the blocks only they reach', () => {
    const text = flowAgentContext(saga, packs, 'flow-happy')
    const said = entriesUnder(text, steps)
    expect(said).toContain('- at the same time as the step above, message: The courier is booked. — Shipping service -> Courier API (Book a pickup)')
    expect(said).toContain('- at the same time as the step above, message: And emails the confirmation. — Notification service -> Email provider')
    const touched = entriesUnder(text, blocks)
    expect(touched).toContain('- Courier API (External system) — Owner: not recorded')
    expect(touched).toContain('- Email provider (External system) — Owner: not recorded')
    expect(text).not.toContain('Context shortened')
  })
})

describe('the way a response travels', () => {
  it('goes from the payment service back to the saga when the payment never answers', () => {
    const said = entriesUnder(flowAgentContext(saga, packs, 'flow-payment-hangs'), steps)
    expect(said.find(line => line.includes('The failure goes back to the saga'))).toMatch(
      / — Payment service -> Saga orchestrator \(in response to: Charge \(idempotency key: order id\)\)$/,
    )
  })

  it('is reversed for a main or parallel response only, with the label named as the request', () => {
    const asked: Step = { id: 'a', type: 'message', caption: 'Ask.', edge: 'labelled' }
    const text = flowAgentContext({
      ...model([node('web', 'service'), node('api', 'service')], [{ ...edge('web', 'api', {}, 'labelled'), label: 'Get order' }, edge('web', 'api', {}, 'bare')]),
      flows: [{ id: 'f', name: 'Read', steps: [
        { ...asked, parallel: [{ id: 'b', type: 'response', caption: 'Answer beside.', edge: 'labelled' }] },
        { id: 'c', type: 'response', caption: 'Answer.', edge: 'bare' },
        { id: 'd', type: 'timeout', caption: 'Wait.', edge: 'labelled' },
      ] }],
    }, packs, 'f')
    expect(entriesUnder(text, steps)).toEqual([
      '- message: Ask. — web -> api (Get order)',
      '- at the same time as the step above, response: Answer beside. — api -> web (in response to: Get order)',
      '- response: Answer. — api -> web',
      '- timeout: Wait. — web -> api (Get order)',
    ])
  })
})

describe('parallel work in a scenario', () => {
  const small = (flowSteps: Step[]): Model => ({
    ...model([
      { ...node('api', 'service'), name: 'API' },
      { ...node('db', 'database'), name: 'Store' },
      { ...node('mail', 'service', { instances: 2 }), name: 'Mailer', about: { owner: 'Messaging team' }, evidence: { instances: { origin: 'inferred' } } },
    ], [
      { ...edge('api', 'db', { retries: 2 }, 'save'), evidence: { retries: { origin: 'inferred' } } },
      { ...edge('api', 'mail', { timeoutMs: 100 }, 'send'), evidence: { timeoutMs: { origin: 'generated' } } },
    ]),
    decisions: [
      { id: 'd1', target: 'mail', status: 'accepted', statement: 'Send each email once.' },
      { id: 'd2', target: 'send', status: 'accepted', statement: 'Drop email after a day.' },
      { id: 'd3', target: 'mail', status: 'superseded', statement: 'Send by fax.' },
    ],
    flows: [{ id: 'f', name: 'Order', steps: flowSteps }],
  })
  const save: Step = { id: 's1', type: 'message', caption: 'Save it.', edge: 'save' }
  const send: Step = { id: 's1a', type: 'message', caption: 'Email it.', edge: 'send' }

  it('carries the owner, decisions and unknowns of a block and connection only parallel work reaches', () => {
    const text = flowAgentContext(small([{ ...save, parallel: [send] }]), packs, 'f')
    expect(entriesUnder(text, blocks)).toContain('- Mailer (Service) — Owner: Messaging team')
    expect(entriesUnder(text, 'Decisions about them')).toEqual(['- Send each email once.', '- Drop email after a day.'])
    expect(entriesUnder(text, unknown)).toEqual([
      '- "instances" was inferred, not confirmed by a person',
      '- "retries" was inferred, not confirmed by a person',
      '- "timeoutMs" was generated, not confirmed by a person',
    ])
  })

  it('reads parallel work inside parallel work', () => {
    const nested: Step = { id: 's1b', type: 'process', caption: 'Meanwhile.', parallel: [send] }
    const text = flowAgentContext(small([{ ...save, parallel: [nested] }]), packs, 'f')
    expect(entriesUnder(text, steps)).toHaveLength(3)
    expect(text).toContain('Send each email once.')
  })

  it('says the facts of a connection once however often the scenario travels it', () => {
    const again: Step[] = Array.from({ length: 10 }, (_, at) => ({ ...save, id: `r${at}`, parallel: [{ ...save, id: `p${at}` }] }))
    const text = flowAgentContext(small(again), packs, 'f')
    expect(entriesUnder(text, unknown)).toEqual(['- "retries" was inferred, not confirmed by a person'])
    expect(text).not.toContain('more unconfirmed readings')
  })

  it('counts parallel steps against the step limit and says how many were left out', () => {
    const many: Step[] = Array.from({ length: 20 }, (_, at) => ({ id: `n${at}`, type: 'note', caption: `Main ${at}.`, parallel: [{ id: `q${at}`, type: 'note', caption: `Beside ${at}.` }] }))
    const said = entriesUnder(flowAgentContext(small(many), packs, 'f'), steps)
    expect(said).toHaveLength(31)
    expect(said.at(-1)).toBe('- …and 10 more steps.')
  })

  it('says how many blocks were left out, and keeps their decisions and unknowns', () => {
    const crowd = Array.from({ length: 23 }, (_, at) => node(`n${at}`, 'service'))
    const base = small([{ id: 's', type: 'process', caption: 'All at once.', nodes: crowd.map(one => one.id), parallel: [send] }])
    const text = flowAgentContext({ ...base, nodes: [...crowd, ...base.nodes] }, packs, 'f')
    expect(entriesUnder(text, blocks)).toHaveLength(21)
    expect(entriesUnder(text, blocks).at(-1)).toBe('- …and 5 more blocks.')
    expect(text).toContain('Send each email once.')
    expect(text).toContain('"instances" was inferred')
  })

  it('stays within the size limit and says so when long parallel captions fill it', () => {
    const long: Step[] = Array.from({ length: 15 }, (_, at) => ({ ...save, id: `l${at}`, caption: 'x'.repeat(500), parallel: [{ ...send, id: `m${at}`, caption: 'y'.repeat(500) }] }))
    const text = flowAgentContext(small(long), packs, 'f')!
    expect(text.length).toBeLessThanOrEqual(6000)
    expect(text).toContain('Context shortened')
  })

  it('does not resolve parallel work in another diagram against this one', () => {
    const away: Step = { ...send, diagram: 'child', nodes: ['mail'] }
    const text = flowAgentContext(small([{ ...save, parallel: [away] }]), packs, 'f', [], 'home')
    expect(text).toContain('- at the same time as the step above, message: Email it. (another diagram)')
    expect(text).toContain('Ask for their context and decisions separately.')
    expect(text).not.toContain('Mailer')
    expect(text).not.toContain('Send each email once.')
    expect(text).not.toContain('Drop email after a day.')
  })

  it('resolves parallel work in this diagram beside a step in another one', () => {
    const text = flowAgentContext(small([{ ...save, diagram: 'child', parallel: [send] }]), packs, 'f', [], 'home')
    expect(text).toContain('message: Save it. (another diagram)')
    expect(text).toContain('Email it. — API -> Mailer')
    expect(text).not.toContain('Store')
  })
})
