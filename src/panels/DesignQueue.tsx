import { PlanDrawings } from './PlanDrawings.tsx'
import { useState } from 'react'
import { writeDesign, type DesignEdit } from '../io/offlineDesigns.ts'
import { notifyQueue, progressScope } from '../io/progressJournal.ts'
import { downloadDiagram } from '../io/importExport.ts'
import { maxPlanBytes } from '../io/planBundle.ts'
import { designConflict, nextDesign } from '../io/designSync.ts'
import type { AccountPlan } from '../io/accountPlans.ts'

/** Keep a recovery path even when the account plan was deleted on another device. */
export function PendingDesign({ uid, edit, plan, removed, disabled }: {
  uid: string; edit: DesignEdit; plan?: AccountPlan; removed?: boolean; disabled: boolean
}) {
  const [error, setError] = useState('')
  const changed = plan && !plan.fromDevice && designConflict(edit, plan.bundle)
  const merged = plan && nextDesign(edit, plan)
  const tooLarge = plan && !changed && (!merged ||
    new TextEncoder().encode(JSON.stringify({ version: merged.revisions ? 2 : 1, ...merged })).length > maxPlanBytes)
  async function discard() {
    if (!window.confirm('Discard the diagram edits on this device? This cannot undo edits already sent to your account.')) return
    try {
      if (!await writeDesign(progressScope(uid), edit.id, edit.token, null)) throw new Error()
      notifyQueue()
    } catch {
      setError('Could not discard these edits. Reopen the plan to check for newer work.')
    }
  }
  return <div className="target-picker plan-warning">
    {!plan && <strong>{edit.base.name}</strong>}
    <p role="status">{removed ? 'Account plan unavailable. Download your diagrams to keep them.'
      : tooLarge ? 'This revision and its recovery history exceed 700 KB. Download your edits or reduce the diagram size.'
      : changed ? 'Another device changed the diagrams. Sync paused. Download your edits before switching to the account version.'
      : 'Diagram edits saved on this device. Sync pending.'}</p>
    {changed && !removed && plan && <details className="plan-history">
      <summary>View account version</summary>
      <PlanDrawings bundle={plan.bundle} />
    </details>}
    <div className="target-tools">
      {(['current', 'target'] as const).map(side => <button type="button" className="button" key={side}
        onClick={() => downloadDiagram(edit.bundle[side].model, edit.bundle[side].name)}>Download {side}</button>)}
      {!removed && !changed && !tooLarge && <button type="button" className="button" disabled={disabled}
        onClick={() => window.dispatchEvent(new Event('sruja-resume-progress'))}>Retry diagram sync</button>}
      <button type="button" className="button" disabled={disabled} onClick={() => void discard()}>Discard diagram edits</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </div>
}
