import { describe, expect, it } from 'vitest'
import { answerEffect, answeredButBlocking } from './answerEffect.ts'

describe('what an answer does to a question', () => {
  it('says a broken rule still blocks until the design changes', () => {
    const broken = { kind: 'invariant', outcome: 'violated' } as const
    expect(answerEffect(broken)).toContain('still blocks checks until the design is changed')
    expect(answeredButBlocking(broken)).toContain('Change the design')
  })

  it('says an unconfirmed setting still blocks until it is confirmed', () => {
    const unconfirmed = { kind: 'invariant', outcome: 'unverified' } as const
    expect(answerEffect(unconfirmed)).toContain('still blocks checks until the setting is confirmed')
    expect(answeredButBlocking(unconfirmed)).toContain('Confirm the setting')
  })

  it('warns of no block for a suggestion, and says the design stays as it is', () => {
    const suggestion = { kind: 'advisory' } as const
    expect(answerEffect(suggestion)).toContain('does not change the design')
    expect(answeredButBlocking(suggestion)).toBeNull()
  })
})
