import { CONFIRMATION_RULE } from '../rules/startHere.ts'
import type { Finding } from '../rules/types.ts'

/** Evidence already has its own mark. Only design questions belong in the badge and its tooltip. */
export function designFindings(findings: readonly Finding[]) {
  return findings.filter(finding => finding.packId !== 'core' || finding.ruleId !== CONFIRMATION_RULE)
}
