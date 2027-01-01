import { describe, expect, it } from 'vitest'
import { core } from '../packs/core/manifest.ts'
import { edge, model, node } from '../testing/fixtures.ts'
import { assumptionCount, edgeFactState, nodeFactState } from './factState.ts'

describe('nodeFactState', () => {
  it('returns none when no evidence exists even if values are present', () => {
    const result = nodeFactState(node('api', 'service', { instances: 3, stateless: false }), [core])
    expect(result).toEqual({ state: 'none', assumed: false, unknown: false, assumedKeys: [], unknownKeys: [] })
  })

  it('does not infer confirmation from human origin alone', () => {
    const result = nodeFactState(
      { ...node('api', 'service', { instances: 2 }), evidence: { instances: { origin: 'human' } } },
      [core],
    )
    expect(result.state).toBe('none')
    expect(result.assumed).toBe(false)
    expect(result.unknown).toBe(false)
  })

  it('returns confirmed when all evidence entries are confirmed and nothing is unknown', () => {
    const result = nodeFactState(
      {
        ...node('api', 'service', { instances: 2, stateless: true }),
        evidence: {
          instances: { origin: 'inferred', tool: 'outline import', confirmedBy: 'Ada', confirmedAt: '2026-12-20T00:00:00Z' },
          stateless: { origin: 'generated', confirmed: true },
        },
      },
      [core],
    )
    expect(result).toEqual({ state: 'confirmed', assumed: false, unknown: false, assumedKeys: [], unknownKeys: [] })
  })

  it('marks unconfirmed inferred or generated entries as assumed', () => {
    const result = nodeFactState(
      {
        ...node('api', 'service', { instances: 2, stateless: true }),
        evidence: {
          instances: { origin: 'inferred', tool: 'outline import', confidence: 0.6 },
          stateless: { origin: 'generated', actor: 'agent' },
        },
      },
      [core],
    )
    expect(result.state).toBe('assumed')
    expect(result.assumed).toBe(true)
    expect(result.assumedKeys).toEqual(['instances', 'stateless'])
  })

  it('marks partial-source blocks with missing settings as unknown', () => {
    const result = nodeFactState(
      {
        ...node('api', 'service', {}),
        evidence: { '': { origin: 'human', tool: 'outline import' } },
      },
      [core],
    )
    expect(result.state).toBe('unknown')
    expect(result.unknown).toBe(true)
    expect(result.unknownKeys).toContain('instances')
    expect(result.unknownKeys).toContain('stateless')
  })

  it('tracks both assumed and unknown when both exist', () => {
    const result = nodeFactState(
      {
        ...node('api', 'service', { instances: 2 }),
        evidence: {
          '': { origin: 'inferred', tool: 'mermaid import' },
          instances: { origin: 'inferred', tool: 'mermaid import' },
        },
      },
      [core],
    )
    expect(result.state).toBe('assumed')
    expect(result.assumed).toBe(true)
    expect(result.unknown).toBe(true)
    expect(result.unknownKeys).toContain('stateless')
  })
})

describe('edgeFactState', () => {
  it('never infers confirmation from value presence or human origin', () => {
    expect(edgeFactState(edge('a', 'b', { timeoutMs: 2000 })).state).toBe('none')
    expect(edgeFactState({ ...edge('a', 'b', { timeoutMs: 2000 }), evidence: { timeoutMs: { origin: 'human' } } }).state).toBe('none')
  })

  it('returns confirmed when all edge evidence is confirmed', () => {
    const result = edgeFactState({
      ...edge('a', 'b', { timeoutMs: 2000 }),
      evidence: { timeoutMs: { origin: 'inferred', confirmedBy: 'Ada' } },
    })
    expect(result.state).toBe('confirmed')
    expect(result.assumed).toBe(false)
    expect(result.unknown).toBe(false)
  })

  it('returns assumed for unconfirmed inferred or generated edge evidence', () => {
    const result = edgeFactState({
      ...edge('a', 'b', { timeoutMs: 2000 }),
      evidence: { timeoutMs: { origin: 'generated', confidence: 0.4 } },
    })
    expect(result.state).toBe('assumed')
    expect(result.assumed).toBe(true)
    expect(result.assumedKeys).toEqual(['timeoutMs'])
  })

  it('returns unknown for unconfirmed partial-source edge evidence', () => {
    const result = edgeFactState({
      ...edge('a', 'b'),
      evidence: { '': { origin: 'imported', tool: 'deployed file' } },
    })
    expect(result.state).toBe('unknown')
    expect(result.unknown).toBe(true)
  })
})

describe('assumptionCount', () => {
  it('leaves out notes and only promises labels for items with a marker', () => {
    const evidence = { '': { origin: 'generated' } } as const
    const drawing = model([{ ...node('a', 'note'), evidence }, { ...node('b', 'group'), evidence }], [])
    expect(assumptionCount(drawing)).toBe(1)
    expect(assumptionCount(drawing, true)).toBe(0)
  })

  it('counts items once and leaves the remaining assumption after one confirmation', () => {
    const inferred = { origin: 'inferred' } as const
    const drawing = (confirmed: boolean) => model([
      node('a', 'service'),
      { ...node('b', 'service'), evidence: { '': { ...inferred, confirmed: true } } },
    ], [{ ...edge('a', 'b'), evidence: { '': { ...inferred, confirmed }, timeoutMs: inferred } }])
    expect(assumptionCount(drawing(false))).toBe(1)
    expect(assumptionCount(drawing(true))).toBe(1)
  })

  it('keeps an explicitly unknown retry count visible without calling it an assumption', () => {
    const call = { ...edge('a', 'b'), evidence: { retries: { origin: 'human', certainty: 'unknown' } } } as const
    expect(edgeFactState(call)).toMatchObject({ state: 'unknown', unknownKeys: ['retries'] })
    expect(assumptionCount(model([], [call]))).toBe(0)
  })
})
