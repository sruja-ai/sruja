import type { Finding } from '../rules/types.ts'

type Checked = Pick<Finding, 'kind' | 'outcome'>

/** Returns what saving an answer does and does not do, shown while it is written. */
export function answerEffect(question: Checked): string {
  if (question.kind !== 'invariant') return 'Saves your reasoning as a comment. It does not change the design.'
  return question.outcome === 'unverified'
    ? 'Saves your reasoning as a comment. This still blocks checks until the setting is confirmed.'
    : 'Saves your reasoning as a comment. This still blocks checks until the design is changed.'
}

/** Returns the warning for an answered question that still blocks checks, or null for a suggestion. */
export function answeredButBlocking(question: Checked): string | null {
  if (question.kind !== 'invariant') return null
  return question.outcome === 'unverified'
    ? 'Answered, but still blocks checks. Confirm the setting to clear it.'
    : 'Answered, but still blocks checks. Change the design to clear it.'
}
