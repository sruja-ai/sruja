import { useUi } from './ui.ts'

/** Says which policies of a stored diagram were left out as it came on screen. Says nothing when all of them read. */
export function tellPoliciesLeftOut(warnings: readonly string[]): void {
  if (warnings.length === 0) return
  useUi.getState().toast('info', 'Some policies of this diagram do not read, so they are left out.', { detail: warnings.slice(0, 4).join('\n') })
}
