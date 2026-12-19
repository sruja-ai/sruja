import type { Finding } from '../rules/types.ts'
import { useUi } from '../state/ui.ts'

/** The newly opened panel or diagram may replace the element that started the action. */
export function focusReview() {
  requestAnimationFrame(() => {
    const first = document.querySelector<HTMLElement>('#inspector-panel .finding__main')
    const target = first ?? document.getElementById('tab-review')
    target?.focus()
  })
}

/** Navigation hints belong to the editor. Changing a finding's propertyKey changes review comparisons. */
export function openFindingProperties(finding: Finding, keyboard: boolean) {
  const key = finding.propertyKey ?? (finding.ruleId === 'core-no-timeout' ? 'timeoutMs' : undefined)
  useUi.getState().setTab('properties', key)
  if (!keyboard) return
  requestAnimationFrame(() => {
    const field = document.querySelector<HTMLElement>('#inspector-panel [data-review-field] :is(input, select, textarea, [role="switch"], [role="radio"]):enabled')
    const target = field ?? document.getElementById('tab-properties')
    target?.focus()
    field?.scrollIntoView({ block: 'center' })
  })
}
