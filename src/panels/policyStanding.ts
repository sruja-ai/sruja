import type { CheckResult, RaisedCheck } from '../io/policy.ts'

export function policyAsideKey(policyId: string, ruleId: string): string {
  return JSON.stringify([policyId, ruleId])
}

export const policyResultLabels = {
  raised: 'Questions raised',
  notRaised: 'No question raised',
  missingInformation: 'Missing information',
  noTargets: 'No matching blocks or connections',
  disabled: 'Disabled checks',
  setAside: 'Set aside',
}

export function groupPolicyChecks(checks: readonly CheckResult[], isSetAside: (check: CheckResult) => boolean) {
  const groups = {
    raised: [] as RaisedCheck[],
    notRaised: [] as CheckResult[],
    missingInformation: [] as CheckResult[],
    noTargets: [] as CheckResult[],
    disabled: [] as CheckResult[],
    setAside: [] as CheckResult[],
  }

  for (const check of checks) {
    if (isSetAside(check)) groups.setAside.push(check)
    else if (check.status === 'raised') groups.raised.push(check)
    else if (check.status === 'noTargets') groups.noTargets.push(check)
    else if (check.status === 'disabled') groups.disabled.push(check)
    else if (check.missingInformation) groups.missingInformation.push(check)
    else groups.notRaised.push(check)
  }

  return groups
}
