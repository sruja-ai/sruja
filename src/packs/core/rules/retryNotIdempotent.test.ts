import { describe, expect, it } from 'vitest'
import type { Props } from '../../../model/types.ts'
import { askedBy, edge, model, node } from '../../../testing/fixtures.ts'

const rule = 'core-retry-not-idempotent'
const asks = (props: Props) => askedBy(rule, model([], [edge('svc', 'ext', props)])).map((f) => f.targetId)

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
})
