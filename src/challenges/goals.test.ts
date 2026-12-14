import { describe, expect, it } from 'vitest'
import type { Model } from '../model/types.ts'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { allMet, checkGoals } from './goals.ts'
import type { Challenge, Goal } from './types.ts'

/** A challenge with one goal, for asking what a goal says about a model. */
function about(goal: Goal, drawn: Model): { met: boolean } {
  const challenge: Challenge = {
    id: 'test',
    name: 'Test',
    brief: '',
    learn: [],
    goals: [goal],
    hints: [],
    debrief: '',
    start: () => drawn,
  }
  return checkGoals(challenge, drawn, [core])[0]!
}

describe('a quiet goal', () => {
  it('is met when the rule asks nothing', () => {
    const running = model(
      [node('lb1', 'loadBalancer', { instances: 2 }), node('svc1', 'service', { instances: 2 })],
      [edge('lb1', 'svc1')],
    )

    expect(about({ kind: 'quiet', label: '', ruleId: 'core-single-instance-service' }, running).met).toBe(true)
  })

  it('is not met when the rule still asks', () => {
    const alone = model(
      [node('lb1', 'loadBalancer', { instances: 2 }), node('svc1', 'service', { instances: 1 })],
      [edge('lb1', 'svc1')],
    )

    expect(about({ kind: 'quiet', label: '', ruleId: 'core-single-instance-service' }, alone).met).toBe(false)
  })

  it('is not met by a question that was put aside', () => {
    const putAside = model(
      [node('lb1', 'loadBalancer', { instances: 2 }), node('svc1', 'service', { instances: 1 })],
      [edge('lb1', 'svc1')],
      ['core-single-instance-service:svc1'],
    )

    expect(about({ kind: 'quiet', label: '', ruleId: 'core-single-instance-service' }, putAside).met).toBe(false)
  })

  it('is met once its rule only asks gently', () => {
    const cached = model(
      [node('svc1', 'service', { instances: 2 }), node('db1', 'database'), node('cache1', 'cache', { instances: 2, ttlSeconds: 300 })],
      [edge('svc1', 'db1', { interaction: 'read-write' }), edge('svc1', 'cache1', { interaction: 'reads' })],
    )
    const without = model([node('svc1', 'service', { instances: 2 }), node('db1', 'database')], [edge('svc1', 'db1', { interaction: 'read-write' })])

    // Beside a cache the rule still asks, gently, to check the cache takes these reads: the design has answered it.
    expect(about({ kind: 'quiet', label: '', ruleId: 'core-db-no-cache' }, cached).met).toBe(true)
    expect(about({ kind: 'quiet', label: '', ruleId: 'core-db-no-cache' }, without).met).toBe(false)
  })

  it('is not met by a rule that speaks only gently, which is never gentle about what it asks', () => {
    const alone = model([node('svc1', 'service'), node('cache1', 'cache', { instances: 1 })], [edge('svc1', 'cache1')])
    const two = model([node('svc1', 'service'), node('cache1', 'cache', { instances: 2 })], [edge('svc1', 'cache1')])

    expect(about({ kind: 'quiet', label: '', ruleId: 'core-cache-one-instance' }, alone).met).toBe(false)
    expect(about({ kind: 'quiet', label: '', ruleId: 'core-cache-one-instance' }, two).met).toBe(true)
  })
})

describe('a hasBlock goal', () => {
  it('counts blocks of the kind asked for', () => {
    const caches = model([node('cache1', 'cache'), node('cache2', 'cache')])

    expect(about({ kind: 'hasBlock', label: '', type: 'cache', atLeast: 2 }, caches).met).toBe(true)
    expect(about({ kind: 'hasBlock', label: '', type: 'cache', atLeast: 3 }, caches).met).toBe(false)
    expect(about({ kind: 'hasBlock', label: '', type: 'cache' }, caches).met).toBe(true)
  })

  it('counts only the blocks that match its condition', () => {
    const oneSet = model([node('cache1', 'cache', { ttlSeconds: 60 }), node('cache2', 'cache')])

    expect(about({ kind: 'hasBlock', label: '', type: 'cache', atLeast: 2, when: { prop: 'ttlSeconds', isSet: true } }, oneSet).met).toBe(false)
    expect(about({ kind: 'hasBlock', label: '', type: 'cache', atLeast: 1, when: { prop: 'ttlSeconds', isSet: true } }, oneSet).met).toBe(true)
  })

  it('does not count a note as a block', () => {
    const noted = model([node('note1', 'note')])

    expect(about({ kind: 'hasBlock', label: '', type: 'note' }, noted).met).toBe(false)
  })
})

describe('a hasConnection goal', () => {
  it('checks the blocks at both ends and the connection between them', () => {
    const calls = model(
      [node('svc1', 'service'), node('ext1', 'externalSystem')],
      [edge('svc1', 'ext1', { retries: 3 })],
    )

    expect(about({ kind: 'hasConnection', label: '', from: 'service', to: 'externalSystem', when: { prop: 'retries', gte: 1 } }, calls).met).toBe(true)
    expect(about({ kind: 'hasConnection', label: '', from: 'service', to: 'externalSystem', when: { prop: 'retries', gte: 1 } }, model(
      [node('svc1', 'service'), node('ext1', 'externalSystem')],
      [edge('ext1', 'svc1', { retries: 3 })],
    )).met).toBe(false)
    expect(about({ kind: 'hasConnection', label: '', from: 'service', to: 'externalSystem', when: { prop: 'retries', gte: 1 } }, model(
      [node('svc1', 'service'), node('ext1', 'externalSystem')],
      [edge('svc1', 'ext1', { retries: 0 })],
    )).met).toBe(false)
    expect(about({ kind: 'hasConnection', label: '', from: 'service', to: 'externalSystem' }, calls).met).toBe(true)
  })
})

describe('allMet', () => {
  it('holds when every goal is met, and not before', () => {
    const drawn = model(
      [node('lb1', 'loadBalancer', { instances: 2 }), node('svc1', 'service', { instances: 2 })],
      [edge('lb1', 'svc1')],
    )
    const challenge: Challenge = {
      id: 'test',
      name: 'Test',
      brief: '',
      learn: [],
      goals: [
        { kind: 'quiet', label: '', ruleId: 'core-single-instance-service' },
        { kind: 'hasBlock', label: '', type: 'cache' },
      ],
      hints: [],
      debrief: '',
      start: () => drawn,
    }

    expect(allMet(checkGoals(challenge, drawn, [core]))).toBe(false)
    expect(allMet(checkGoals(challenge, model([...drawn.nodes, node('cache1', 'cache')], drawn.edges), [core]))).toBe(true)
    expect(allMet([])).toBe(false)
  })
})
