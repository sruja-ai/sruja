import { describe, expect, it } from 'vitest'
import type { Question } from './engine.ts'
import { startHere } from './startHere.ts'

function card(overrides: Partial<Question> & Pick<Question, 'ruleId' | 'packId' | 'severity'>): Question {
  const { ruleId, packId, severity, ...rest } = overrides
  return {
    ruleId,
    packId,
    severity,
    question: `${packId}:${ruleId}?`,
    why: 'Because.',
    findings: [{ ruleId, packId, severity, targetId: 'svc', question: `${packId}:${ruleId}?`, why: 'Because.' }],
    ...rest,
  }
}

describe('startHere', () => {
  it('returns an empty list when three or fewer cards are given', () => {
    const one = card({ packId: 'core', ruleId: 'a', severity: 'high', kind: 'invariant', outcome: 'violated' })
    const two = card({ packId: 'core', ruleId: 'b', severity: 'warn' })
    const three = card({ packId: 'core', ruleId: 'c', severity: 'info' })

    expect(startHere([])).toEqual([])
    expect(startHere([one])).toEqual([])
    expect(startHere([one, two])).toEqual([])
    expect(startHere([one, two, three])).toEqual([])
  })

  it('ranks violated invariants, unverified invariants, then high, warn, and info advisories', () => {
    const info = card({ packId: 'core', ruleId: 'info', severity: 'info' })
    const warn = card({ packId: 'core', ruleId: 'warn', severity: 'warn' })
    const highAdv = card({ packId: 'core', ruleId: 'high-adv', severity: 'high', kind: 'advisory' })
    const highDefault = card({ packId: 'core', ruleId: 'high-default', severity: 'high' })
    const unverified = card({ packId: 'core', ruleId: 'unverified', severity: 'info', kind: 'invariant', outcome: 'unverified' })
    const violated = card({ packId: 'core', ruleId: 'violated', severity: 'warn', kind: 'invariant', outcome: 'violated' })

    const input = [info, warn, highAdv, highDefault, unverified, violated]
    const result = startHere(input)

    expect(result).toHaveLength(3)
    expect(result[0]).toBe(violated)
    expect(result[1]).toBe(unverified)
    expect(result[2]).toBe(highAdv)
    // Does not mutate input order.
    expect(input).toEqual([info, warn, highAdv, highDefault, unverified, violated])
  })

  it('preserves input order for ties within the same rank', () => {
    const first = card({ packId: 'aws', ruleId: 'r1', severity: 'high' })
    const second = card({ packId: 'core', ruleId: 'r2', severity: 'high', kind: 'advisory' })
    const third = card({ packId: 'gcp', ruleId: 'r3', severity: 'high' })
    const fourth = card({ packId: 'azure', ruleId: 'r4', severity: 'high' })

    const result = startHere([first, second, third, fourth])
    expect(result.map((item) => item)).toEqual([first, second, third])
    expect(result[0]).toBe(first)
    expect(result[1]).toBe(second)
    expect(result[2]).toBe(third)
  })

  it('prefers distinct (packId, ruleId) rules across packs before repeating the same rule', () => {
    const coreR1Violated = card({ packId: 'core', ruleId: 'r1', severity: 'high', kind: 'invariant', outcome: 'violated' })
    const coreR1Unverified = card({ packId: 'core', ruleId: 'r1', severity: 'high', kind: 'invariant', outcome: 'unverified' })
    const coreR2Warn = card({ packId: 'core', ruleId: 'r2', severity: 'warn' })
    const awsR1Info = card({ packId: 'aws', ruleId: 'r1', severity: 'info' })

    const result = startHere([coreR1Violated, coreR1Unverified, coreR2Warn, awsR1Info])
    expect(result).toHaveLength(3)
    expect(result[0]).toBe(coreR1Violated)
    expect(result[1]).toBe(coreR2Warn)
    expect(result[2]).toBe(awsR1Info)
  })

  it('fills remaining slots with repeats in rank order when fewer than three distinct rules exist', () => {
    const violated = card({ packId: 'core', ruleId: 'r1', severity: 'high', kind: 'invariant', outcome: 'violated' })
    const unverified = card({ packId: 'core', ruleId: 'r1', severity: 'warn', kind: 'invariant', outcome: 'unverified' })
    const advisory = card({ packId: 'core', ruleId: 'r1', severity: 'high', kind: 'advisory' })
    const other = card({ packId: 'policy/access', ruleId: 'who-reads', severity: 'info' })

    const result = startHere([advisory, unverified, violated, other])
    expect(result).toHaveLength(3)
    expect(result[0]).toBe(violated)
    expect(result[1]).toBe(other)
    expect(result[2]).toBe(unverified)
  })

  it('treats an invariant with omitted outcome like other proven blockers in the review count', () => {
    const violated = card({ packId: 'core', ruleId: 'v', severity: 'info', kind: 'invariant', outcome: 'violated' })
    const omittedOutcome = card({ packId: 'core', ruleId: 'u', severity: 'info', kind: 'invariant' })
    const highAdv = card({ packId: 'core', ruleId: 'h', severity: 'high', kind: 'advisory' })
    const warnAdv = card({ packId: 'core', ruleId: 'w', severity: 'warn', kind: 'advisory' })

    const result = startHere([warnAdv, highAdv, omittedOutcome, violated])
    expect(result[0]).toBe(omittedOutcome)
    expect(result[1]).toBe(violated)
    expect(result[2]).toBe(highAdv)
  })

  it('handles four cards from one rule by returning the top three original references in rank order', () => {
    const c1 = card({ packId: 'core', ruleId: 'same', severity: 'info' })
    const c2 = card({ packId: 'core', ruleId: 'same', severity: 'warn' })
    const c3 = card({ packId: 'core', ruleId: 'same', severity: 'high' })
    const c4 = card({ packId: 'core', ruleId: 'same', severity: 'high' })

    const result = startHere([c1, c2, c3, c4])
    expect(result).toHaveLength(3)
    expect(result[0]).toBe(c3)
    expect(result[1]).toBe(c4)
    expect(result[2]).toBe(c2)
  })

  it('leaves out values waiting for confirmation, so an imported diagram starts with design questions', () => {
    const confirm = card({ packId: 'core', ruleId: 'core-unconfirmed-evidence', severity: 'warn', kind: 'invariant', outcome: 'unverified' })
    const high = card({ packId: 'core', ruleId: 'one-instance', severity: 'high' })
    const warn = card({ packId: 'core', ruleId: 'no-timeout', severity: 'warn' })
    const info = card({ packId: 'core', ruleId: 'no-cache', severity: 'info' })

    expect(startHere([confirm, info, warn, high])).toEqual([high, warn, info])
    expect(startHere([confirm, confirm, confirm, high])).toEqual([high])
    expect(startHere([confirm, confirm, confirm, confirm])).toEqual([])
  })
})
