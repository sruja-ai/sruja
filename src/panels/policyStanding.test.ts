import { describe, expect, it } from 'vitest'
import type { CheckResult } from '../io/policy.ts'
import { groupPolicyChecks } from './policyStanding.ts'

describe('groupPolicyChecks', () => {
  it('groups each check once and uses the set-aside reason before its result', () => {
    const description = { ruleId: 'r', question: 'q', why: 'w' }
    const checks: CheckResult[] = [
      { ...description, status: 'raised', missingInformation: true, findings: [] },
      { ...description, status: 'notRaised', missingInformation: true },
      { ...description, status: 'notRaised', missingInformation: false },
      { ...description, status: 'noTargets', appliesTo: ['queue'] },
      { ...description, status: 'noTargets', appliesTo: ['queue'] },
      { ...description, status: 'disabled' },
    ]

    expect(groupPolicyChecks(checks, (check) => check === checks[4])).toEqual({
      raised: [checks[0]],
      missingInformation: [checks[1]],
      notRaised: [checks[2]],
      noTargets: [checks[3]],
      disabled: [checks[5]],
      setAside: [checks[4]],
    })
  })
})
