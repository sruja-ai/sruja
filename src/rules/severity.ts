import type { Severity } from './types.ts'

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
