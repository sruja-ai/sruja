import type { Finding, Severity } from './types.ts'

/** How serious a question is, as a word: on its card in the review, and in the list beside its badge on the canvas. */
export function severityLabel(severity: Severity): string {
  switch (severity) {
    case 'high':
      return 'High'
    case 'warn':
      return 'Consider'
    case 'info':
      return 'Info'
  }
}

/**
 * Whether a finding blocks a check and what kind it is, in the words the CLI prints for it: `Blocks CI · invariant · violated`,
 * `Blocks CI · invariant · unverified` or `Does not block CI · advisory`. An invariant blocks however it came out, and a
 * finding whose rule said no kind is an advisory question, as the CLI reads it.
 */
export function blockingLabel(finding: Pick<Finding, 'kind' | 'outcome'>): string {
  if (finding.kind !== 'invariant') return 'Does not block CI · advisory'
  return `Blocks CI · invariant${finding.outcome === undefined ? '' : ` · ${finding.outcome}`}`
}
