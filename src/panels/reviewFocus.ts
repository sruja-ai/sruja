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
  const hint = finding.ruleId === 'core-no-timeout' || finding.ruleId === 'core-timeout-budget' ? 'timeoutMs'
    : finding.ruleId === 'core-single-instance-service' ? 'instances' : undefined
  const key = finding.propertyKey ?? hint
  useUi.getState().setTab('properties', key)
  requestAnimationFrame(() => {
    const panel = document.getElementById('inspector-panel')
    if (panel?.getAttribute('aria-labelledby') !== 'tab-properties') return
    const group = panel.querySelector<HTMLElement>('[data-review-field]')
    if (keyboard) {
      const field = group?.querySelector<HTMLElement>(':is(input, select, textarea, [role="switch"], [role="radio"]):enabled')
      const target = field ?? document.getElementById('tab-properties')
      target?.focus({ preventScroll: true })
    }
    if (group) group.scrollIntoView({ block: 'center' })
    else panel.scrollTop = 0
  })
}
