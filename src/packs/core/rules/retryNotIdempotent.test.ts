import { describe, expect, it } from 'vitest'
import type { Props } from '../../../model/types.ts'
import { mergeFindings } from '../../../rules/engine.ts'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'
import { retryNotIdempotent } from './retryNotIdempotent.ts'

const rule = 'core-retry-not-idempotent'
const asks = (props: Props) => askedBy(rule, model([], [edge('svc', 'ext', props)])).map((f) => f.targetId)
/** The one finding the rule raises for a connection with these properties, or undefined when it asks nothing. */
const findingOf = (props: Props) => askedBy(rule, model([], [edge('svc', 'ext', props)]))[0]

describe(rule, () => {
  it('asks what happens if this goes through twice, of a retried call not said to be safe to repeat', () => {
    const findings = askedBy(rule, model([], [edge('svc', 'ext', { retries: 3 })]))

    expect(findings.map((f) => [f.ruleId, f.severity, f.targetId, f.question])).toEqual([
      ['core-retry-not-idempotent', 'warn', 'svc->ext', 'What happens if this goes through twice?'],
    ])
  })

  it('is quiet when the call is safe to repeat', () => {
    expect(asks({ retries: 3, idempotent: true })).toEqual([])
  })

  it('is quiet when nothing is retried', () => {
    expect(asks({})).toEqual([])
    expect(asks({ idempotent: false })).toEqual([])
  })

  it('is quiet for a read or a take, which do no harm twice', () => {
    expect(asks({ retries: 3, interaction: 'reads' })).toEqual([])
    expect(asks({ retries: 3, interaction: 'takes' })).toEqual([])
  })

  it('asks it of a write, a send and a read-write', () => {
    for (const interaction of ['writes', 'sends', 'read-write']) expect(asks({ retries: 3, interaction })).toEqual(['svc->ext'])
  })

  it('asks it of a line that starts outside the system: what arrives twice is for the one receiving to handle', () => {
    const webhook = model([node('bank', 'externalSystem'), node('hook', 'service')], [edge('bank', 'hook', { retries: 3 })])

    expect(askedBy(rule, webhook).map((f) => f.targetId)).toEqual(['bank->hook'])
  })

  it('asks it the same way when Safe to repeat is off as when it is not said, so both read as one question', () => {
    const both = askedBy(rule, model([], [edge('svc', 'ext', { retries: 3, idempotent: false }), edge('svc', 'other', { retries: 3 })]))

    expect(both.map((f) => [f.targetId, f.why, f.suggestion])).toEqual([
      ['svc->ext', retryNotIdempotent.why, retryNotIdempotent.suggestion],
      ['svc->other', retryNotIdempotent.why, retryNotIdempotent.suggestion],
    ])
    expect(mergeFindings(both)).toHaveLength(1)
  })

  it('explains that the first attempt may have done its work with the reply lost, so a repeat can reach a receiver that already has it', () => {
    const { why } = findingOf({ retries: 3 })!

    expect(why).toContain('first attempt')
    expect(why).toContain('lost')
    expect(why).toMatch(/\bmay\b/)
  })

  it('says Safe to repeat is not said on the connection and the review cannot tell, which leaves the question open', () => {
    const { why } = findingOf({ retries: 3 })!

    expect(why).toContain('Safe to repeat')
    expect(why).toContain('not said')
    expect(why).toContain('cannot tell')
  })

  it('suggests a check: that the one at the other end keeps the request ID and ignores a second request with the same ID, then to say so on the connection', () => {
    const { suggestion } = findingOf({ retries: 3 })!

    expect(suggestion).toContain('request ID')
    expect(suggestion).toContain('same ID')
    expect(suggestion).toContain('Safe to repeat')
  })

  it('never says a duplicate is proven, or that a connection without the flag is unsafe', () => {
    const finding = findingOf({ retries: 3 })!
    const words = `${finding.why} ${finding.suggestion}`

    expect(words).not.toMatch(/\b(unsafe|proven|compliant|pass|passes|passed|fail|fails|failed|failure)\b/i)
    expect(words).not.toMatch(/is taken twice|is placed twice/)
  })
})
