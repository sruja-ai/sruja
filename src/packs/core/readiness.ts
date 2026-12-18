import type { Model } from '../../model/types.ts'

/*
 * The Production readiness profile (roadmap #165): one switch for the three questions a reviewer
 * preparing for production wants answered — who owns each component, where its runbook is, and
 * where its health can be checked. Each stays available on its own; the profile turns the three
 * together, and off again, in one step.
 */

/** The optional rules the profile covers, in the order the panel lists them. */
export const READINESS_RULES: readonly string[] = ['core-no-owner', 'core-no-runbook', 'core-no-dashboard']

/** Whether the profile stands fully on: every rule it covers is enabled. */
export function readinessProfileOn(model: Pick<Model, 'enabledRules'>): boolean {
  const enabled = new Set(model.enabledRules ?? [])
  return READINESS_RULES.every((rule) => enabled.has(rule))
}

/** The enabled rules with the profile switched on or off, touching only the three it covers. */
export function withReadinessProfile(enabledRules: readonly string[] | undefined, on: boolean): string[] {
  const kept = (enabledRules ?? []).filter((rule) => !READINESS_RULES.includes(rule))
  return on ? [...kept, ...READINESS_RULES] : kept
}
