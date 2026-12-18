import { describe, expect, it } from 'vitest'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'
import type { EvidenceRecord } from '../../../model/types.ts'

const rule = 'core-unconfirmed-evidence'

describe(rule, () => {
  it('asks about an inferred value nobody confirmed', () => {
    const findings = askedBy(rule, model([{ ...node('svc', 'service'), evidence: { timeoutMs: { origin: 'inferred', tool: 'outline import' } } }]))
    expect(findings).toHaveLength(1)
    expect(findings[0]).toMatchObject({ kind: 'invariant', outcome: 'unverified', targetId: 'svc' })
    expect(findings[0]?.why).toContain('timeoutMs')
    // The tool is shown beside the value; the question key must not carry it into saved comments.
    expect(findings[0]?.why).not.toContain('outline import')
  })

  it('asks the same question whatever tool made the guess, or how sure it was', () => {
    const why = (evidence: EvidenceRecord) => askedBy(rule, model([{ ...node('svc', 'service'), evidence }]))[0]?.why
    expect(why({ timeoutMs: { origin: 'inferred', tool: 'outline import', confidence: 0.6 } })).toBe(
      why({ timeoutMs: { origin: 'inferred', actor: 'an agent' } }),
    )
  })

  it('is quiet once a person confirms it, leaving the origin in place', () => {
    const confirmed = { origin: 'inferred' as const, confirmedBy: 'Ada', confirmedAt: '2026-12-18T00:00:00Z' }
    expect(askedBy(rule, model([{ ...node('svc', 'service'), evidence: { timeoutMs: confirmed } }]))).toEqual([])
  })

  it('does not ask about a value a person or an import supplied', () => {
    const supplied = { timeoutMs: { origin: 'human' as const }, retries: { origin: 'imported' as const, tool: 'terraform' } }
    expect(askedBy(rule, model([{ ...node('svc', 'service'), evidence: supplied }]))).toEqual([])
  })

  it('asks about a generated value on a connection too, and says how sure it was', () => {
    const findings = askedBy(
      rule,
      model([node('a', 'service'), node('b', 'database')], [{ ...edge('a', 'b'), evidence: { retries: { origin: 'generated', actor: 'agent', confidence: 0.4 } } }]),
    )
    expect(findings).toHaveLength(1)
    expect(findings[0]?.targetId).toBe('a->b')
    expect(findings[0]?.why).not.toContain('confidence')
  })

  it('still asks on a line that depends on something, where no traffic rule is asked', () => {
    const findings = askedBy(
      rule,
      model([node('a', 'service'), node('b', 'database')], [{ ...edge('a', 'b', { interaction: 'depends' }), evidence: { depends: { origin: 'generated', tool: 'agent proposal' } } }]),
    )
    expect(findings).toHaveLength(1)
    expect(findings[0]?.targetId).toBe('a->b')
  })

  it('asks once for each unconfirmed property', () => {
    const findings = askedBy(rule, model([{ ...node('svc', 'service'), evidence: { timeoutMs: { origin: 'inferred' }, retries: { origin: 'generated' } } }]))
    expect(findings).toHaveLength(2)
  })

  it('names what it is asking about when the evidence is of the block itself', () => {
    const findings = askedBy(rule, model([{ ...node('svc', 'service'), evidence: { '': { origin: 'inferred', tool: 'outline import' } } }]))
    expect(findings).toHaveLength(1)
    expect(findings[0]?.why).toMatch(/^The block or connection was inferred, and nobody has confirmed it\./)
    expect(findings[0]?.why).not.toMatch(/^ was/)
  })
})
