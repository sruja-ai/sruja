import { describe, expect, it } from 'vitest'
import { questionKey, runRules, mergeFindings } from '../rules/engine.ts'
import { findingKey } from '../rules/types.ts'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { designNotesOf } from './designNotes.ts'
import { addDecision, decisionsAbout, supersedeDecision } from '../model/decisions.ts'

/**
 * The design notes are what someone takes to the design meeting: the questions the review still asks,
 * what was put aside and why, and what the review leaves to the people in the room. They are notes,
 * said to be nothing more: not an audit, and not a compliance record.
 */
describe('the design notes', () => {
  it('uses singular labels for a single block or connection', () => {
    const one = model([node('svc1', 'service')])
    const two = model([node('lb1', 'load-balancer'), node('svc1', 'service')], [edge('lb1', 'svc1')])

    expect(designNotesOf(one, [core], 'Orders')).toContain('1 block · 0 connections.')
    expect(designNotesOf(two, [core], 'Orders')).toContain('2 blocks · 1 connection.')
  })

  it('says the drawing, the questions still open with their reasons and advice, and what the review does not check', () => {
    const m = model([node('lb1', 'load-balancer'), node('svc1', 'service')], [edge('lb1', 'svc1')])

    const said = designNotesOf(m, [core], 'Orders')

    expect(said).toContain('# Design notes — Orders')
    expect(said).toContain('not an audit')
    expect(said).toContain('## Open questions')
    expect(said).toContain('What happens when this instance dies?')
    expect(said).toContain('Run at least two instances, or switch on autoscaling with a minimum of two.')
    expect(said).toContain('## What the review does not check')
    expect(said).toContain('**Capacity**')
  })

  it('lists what was put aside with the reason that was given for it, and not among the questions still open', () => {
    const m = model([node('lb1', 'load-balancer'), node('svc1', 'service')], [edge('lb1', 'svc1')])
    const asked = mergeFindings(runRules(m, [core]))[0]!
    const withAside = {
      ...m,
      dismissed: asked.findings.map(findingKey),
      dismissalNotes: { [questionKey(asked)]: 'Accepted risk: traffic stays inside the cluster.' },
    }

    const said = designNotesOf(withAside, [core], 'Orders')

    expect(said).toContain('## Put aside')
    expect(said).toContain('Accepted risk: traffic stays inside the cluster.')
    // What was put aside is no longer counted among what is open.
    const open = said.split('## Put aside')[0]!
    expect(open).not.toContain(asked.question)
  })

  it('says a question put aside without a reason, so the meeting knows it was set down and not answered', () => {
    const m = model([node('lb1', 'load-balancer'), node('svc1', 'service')], [edge('lb1', 'svc1')])
    const asked = mergeFindings(runRules(m, [core]))[0]!
    const withAside = { ...m, dismissed: asked.findings.map(findingKey) }

    const said = designNotesOf(withAside, [core], 'Orders')

    expect(said).toContain('no reason given')
  })
})

describe('the design notes with answers', () => {
  it('lists a question answered with a comment under Answered, with who answered and their words, and not among what is open', () => {
    const m = model([node('lb1', 'load-balancer'), node('svc1', 'service')], [edge('lb1', 'svc1')])
    const asked = mergeFindings(runRules(m, [core]))[0]!
    const withAnswer = {
      ...m,
      comments: [{ id: 'c1', target: questionKey(asked), author: 'Asha', at: '2026-12-13T10:15:00Z', text: 'Accepted risk: the vendor guarantees failover.' }],
    }

    const said = designNotesOf(withAnswer, [core], 'Orders')

    expect(said).toContain('## Answered')
    expect(said).toContain('Answered by Asha: Accepted risk: the vendor guarantees failover.')
    expect(said.split('## Answered')[0]!).not.toContain(asked.question)
  })

  it('lists comments whose target is gone as belonging to nothing', () => {
    const m = model([node('svc1', 'service')], [], [], [{ id: core.id, version: core.version }])
    const withStray = {
      ...m,
      comments: [{ id: 'c1', target: 'no-such-block', author: 'Asha', at: '2026-12-13T10:15:00Z', text: 'What happened to the replica?' }],
    }

    const said = designNotesOf(withStray, [core], 'Orders')

    expect(said).toContain('## Comments belonging to nothing')
    expect(said).toContain('What happened to the replica?')
  })
})

describe('the decisions in the design notes (roadmap #172)', () => {
  it('carries each decision beside the name of what it was about, and the successor after the superseded one', () => {
    let m = model([node('svc1', 'service'), node('queue1', 'queue')], [edge('svc1', 'queue1', { interaction: 'sends' })])
    m = addDecision(m, 'svc1', { statement: 'Call fulfilment directly.', context: 'One caller, no peak to smooth.' })
    const first = decisionsAbout(m, 'svc1')[0]!
    m = supersedeDecision(m, first.id, { statement: 'Queue the fulfilment | instead.' })

    const said = designNotesOf(m, [core], 'Orders')

    expect(said).toContain('## Decisions')
    expect(said).toContain('Call fulfilment directly.')
    expect(said).toContain('One caller, no peak to smooth.')
    expect(said).toContain('superseded')
    expect(said).toContain('Queue the fulfilment \\| instead.')
    expect(said).toContain('svc1')
  })

  it('leaves a link that would not open out, and says nothing when no decision was kept', () => {
    let withUnsafe = model([node('svc1', 'service')])
    withUnsafe = addDecision(withUnsafe, 'svc1', { statement: 'Keep the store inside the zone.', link: 'javascript:alert(1)' })
    const said = designNotesOf(withUnsafe, [core], 'Orders')

    expect(said).toContain('Keep the store inside the zone.')
    expect(said).not.toContain('javascript:')

    const quiet = designNotesOf(model([node('svc1', 'service')]), [core], 'Orders')
    expect(quiet).not.toContain('## Decisions')
  })
})
