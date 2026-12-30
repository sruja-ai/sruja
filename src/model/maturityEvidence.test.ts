import { describe, expect, it } from 'vitest'
import { maturityEvidence } from './maturityEvidence.ts'
import type { EvidenceRecord, ModelEdge, ModelNode } from './types.ts'

function block(id: string, evidence?: EvidenceRecord): ModelNode {
  return { id, type: 'service', name: id, props: {}, ...(evidence && { evidence }) }
}

function link(id: string, evidence?: EvidenceRecord): ModelEdge {
  return { id, from: 'a', to: 'b', props: {}, ...(evidence && { evidence }) }
}

describe('maturityEvidence', () => {
  it('counts items without evidence of their own as missing', () => {
    expect(maturityEvidence([block('svc'), link('svc->db')])).toEqual({ total: 2, missing: 2, unknown: 0, assumed: 0, confirmed: 0 })
  })

  it('sorts whole-item statements into unknown, assumed and confirmed', () => {
    const counts = maturityEvidence([
      block('unrecorded', {}),
      block('guess', { '': { origin: 'human', certainty: 'unknown' } }),
      block('import', { '': { origin: 'inferred', tool: 'outline import', confidence: 0.4 } }),
      block('settled', { '': { origin: 'generated', confirmedBy: 'Ada', confirmedAt: '2026-12-30T00:00:00Z' } }),
    ])
    expect(counts).toEqual({ total: 4, missing: 1, unknown: 1, assumed: 1, confirmed: 1 })
  })

  it('counts an item with only property evidence as missing, since no entry speaks for the whole item', () => {
    const counts = maturityEvidence([
      block('svc', { instances: { origin: 'inferred', tool: 'outline import', confidence: 0.4 } }),
      link('svc->db', { retries: { origin: 'generated', certainty: 'assumed' } }),
    ])
    expect(counts).toEqual({ total: 2, missing: 2, unknown: 0, assumed: 2, confirmed: 0 })
  })

  it('lets an unresolved property hold a stated item back from confirmed', () => {
    const counts = maturityEvidence([
      block('held', { '': { origin: 'imported', confirmedBy: 'Ada', confirmedAt: '2026-12-30T00:00:00Z' }, instances: { origin: 'inferred' } }),
      block('clear', {
        '': { origin: 'imported', confirmedBy: 'Ada', confirmedAt: '2026-12-30T00:00:00Z' },
        instances: { origin: 'inferred', confirmedBy: 'Ada', confirmedAt: '2026-12-30T00:00:00Z' },
      }),
    ])
    expect(counts).toEqual({ total: 2, missing: 0, unknown: 0, assumed: 1, confirmed: 1 })
  })

  it('counts an explicit unknown alongside an assumption on the same item', () => {
    const counts = maturityEvidence([block('svc', { '': { origin: 'human', certainty: 'unknown' }, instances: { origin: 'human', certainty: 'assumed' } })])
    expect(counts).toEqual({ total: 1, missing: 0, unknown: 1, assumed: 1, confirmed: 0 })
  })

  it('confirms an imported or human statement only when a person is named, never from the origin alone', () => {
    const counts = maturityEvidence([
      block('imported-unconfirmed', { '': { origin: 'imported', tool: 'deployed file' } }),
      block('imported-confirmed', { '': { origin: 'imported', tool: 'deployed file', confirmedBy: 'Ada', confirmedAt: '2026-12-30T00:00:00Z' } }),
      block('human-unconfirmed', { '': { origin: 'human' } }),
      block('human-confirmed', { '': { origin: 'human', confirmedBy: 'Asha', confirmedAt: '2026-12-30T00:00:00Z' } }),
    ])
    expect(counts).toEqual({ total: 4, missing: 0, unknown: 0, assumed: 0, confirmed: 2 })
  })

  it('reads the baseline form of confirmation, which carries no name', () => {
    expect(maturityEvidence([block('baseline', { '': { origin: 'human', confirmed: true } })])).toEqual({ total: 1, missing: 0, unknown: 0, assumed: 0, confirmed: 1 })
  })
})
