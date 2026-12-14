import { describe, expect, it } from 'vitest'
import type { Model, ModelEdge, ModelNode } from '../model/types.ts'
import { parseModel } from '../model/validate.ts'
import { core } from '../packs/core/manifest.ts'
import { allMet, checkGoals } from './goals.ts'
import { CHALLENGES, challengeById, nextChallenge } from './levels.ts'

/** Each level's answer, as plain object edits: the change its lesson is about. */
export const solutions: Record<string, (model: Model) => Model> = {
  'one-of-everything': (start) => ({
    ...start,
    nodes: start.nodes.map((node) =>
      node.type === 'loadBalancer' || node.type === 'service' ? { ...node, props: { ...node.props, instances: 2 } } : node,
    ),
    edges: start.edges.map((edge) => (toIs(start, edge, 'database') ? { ...edge, props: { ...edge.props, timeoutMs: 500 } } : edge)),
  }),
  'ten-times-the-reads': (start) => ({
    ...start,
    nodes: start.nodes.map((node) => (node.type === 'cache' ? { ...node, props: { ...node.props, instances: 2, ttlSeconds: 300 } } : node)),
    edges: start.edges.map((edge) => (toIs(start, edge, 'database') ? { ...edge, props: { ...edge.props, interaction: 'writes' } } : edge)),
  }),
  'charged-twice': (start) => ({
    ...start,
    edges: start.edges.map((edge) =>
      toIs(start, edge, 'externalSystem') ? { ...edge, props: { ...edge.props, timeoutMs: 2000, idempotent: true, circuitBreaker: true } } : edge,
    ),
  }),
  'the-queue-that-stops': (start) => ({
    ...start,
    nodes: start.nodes.map((node) => (node.type === 'queue' ? { ...node, props: { ...node.props, consumers: 2, deadLetter: true } } : node)),
  }),
  'a-bad-night': (start) => ({
    ...start,
    nodes: start.nodes.map((node) => (node.type === 'database' ? { ...node, props: { ...node.props, replicas: 2, backups: true } } : node)),
  }),
}

function toIs(model: Model, edge: ModelEdge, type: string): boolean {
  return model.nodes.some((node: ModelNode) => node.id === edge.to && node.type === type)
}

describe('the challenges', () => {
  it('are five, with unique ids, in the order of the spec', () => {
    expect(CHALLENGES.map((challenge) => challenge.id)).toEqual([
      'one-of-everything',
      'ten-times-the-reads',
      'charged-twice',
      'the-queue-that-stops',
      'a-bad-night',
    ])
  })
})

describe.each(CHALLENGES.map((challenge) => [challenge.id, challenge] as const))('%s', (_id, challenge) => {
  it('starts as a valid diagram drawn with core alone', async () => {
    const opened = await parseModel(challenge.start(), [core])

    expect(opened.ok && opened.warnings).toEqual([])
    expect(challenge.start().packs).toEqual([{ id: core.id, version: core.version }])
    expect(challenge.start().challenge).toBe(challenge.id)
  })

  it('starts not cleared', () => {
    const states = checkGoals(challenge, challenge.start(), [core])

    expect(allMet(states)).toBe(false)
    expect(states.filter((state) => state.goal.kind === 'quiet').every((state) => !state.met)).toBe(true)
  })

  it('can be cleared', () => {
    expect(allMet(checkGoals(challenge, solutions[challenge.id]!(challenge.start()), [core]))).toBe(true)
  })

  it('is not cleared by taking everything away', () => {
    const empty = { ...challenge.start(), nodes: [], edges: [], layout: {} }

    expect(allMet(checkGoals(challenge, empty, [core]))).toBe(false)
  })

  it('says its words in short lines', () => {
    const sentences = challenge.brief.split(/[.!?]+/).filter((part) => part.trim() !== '')

    expect(sentences.length).toBeLessThanOrEqual(3)
    expect(challenge.learn.length).toBeGreaterThanOrEqual(1)
    expect(challenge.learn.length).toBeLessThanOrEqual(3)
    expect(challenge.hints.length).toBeGreaterThanOrEqual(1)
    expect(challenge.hints.length).toBeLessThanOrEqual(3)
    const quiet = challenge.goals.filter((goal) => goal.kind === 'quiet')
    expect(quiet.length).toBeGreaterThanOrEqual(2)
    expect(quiet.length).toBeLessThanOrEqual(3)
    expect(challenge.goals.some((goal) => goal.kind !== 'quiet')).toBe(true)
  })
})

describe('finding a challenge', () => {
  it('knows none for an id it has not got', () => {
    expect(challengeById(undefined)).toBeUndefined()
    expect(challengeById('from-the-future')).toBeUndefined()
    expect(challengeById('one-of-everything')?.name).toBe('One of everything')
  })

  it('offers the next one in order, and none after the last', () => {
    expect(nextChallenge('one-of-everything')?.id).toBe('ten-times-the-reads')
    expect(nextChallenge('a-bad-night')).toBeUndefined()
  })
})
