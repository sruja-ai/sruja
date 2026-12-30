import { describe, expect, it } from 'vitest'
import type { Props } from '../../../model/types.ts'
import { mergeFindings, questionKey } from '../../../rules/engine.ts'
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

  it('keeps saved answers and dismissal notes attached without exporting the old wording', () => {
    const [card] = mergeFindings([findingOf({ retries: 3 })!])
    expect(questionKey(card!)).toBe('core:core-retry-not-idempotent:warn:A retry is sent when no answer came back, which is also what happens when the first attempt did its work. Without care, a payment is taken twice or an order is placed twice.:Make the request safe to repeat, with a key the one receiving it remembers, and say so on this connection.')
    expect(JSON.stringify(card)).not.toContain('a payment is taken twice')
  })

  it('explains that the first attempt may have done its work with the reply lost, so a repeat can reach a receiver that already has it', () => {
    const { why } = findingOf({ retries: 3 })!

    expect(why).toContain('first attempt')
    expect(why).toContain('lost')
    expect(why).toMatch(/\bmay\b/)
  })

  it('describes a missing confirmation without claiming that a duplicate occurred', () => {
    const { why } = findingOf({ retries: 3 })!

    expect(why).toContain('Safe to repeat')
    expect(why).toContain('not marked Safe to repeat')
  })

  it('suggests checking a repeated write with the same request ID', () => {
    const { suggestion } = findingOf({ retries: 3 })!

    expect(suggestion).toContain('request ID')
    expect(suggestion).toContain('same request ID')
    expect(suggestion).toContain('Safe to repeat')
  })

  it('never says a duplicate is proven, or that a connection without the flag is unsafe', () => {
    const finding = findingOf({ retries: 3 })!
    const words = `${finding.why} ${finding.suggestion}`

    expect(words).not.toMatch(/\b(unsafe|proven|compliant|pass|passes|passed|fail|fails|failed|failure)\b/i)
    expect(words).not.toMatch(/is taken twice|is placed twice/)
  })
})
