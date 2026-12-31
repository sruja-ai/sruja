import { useEffect, useState } from 'react'
import { addedBlockerWords, checkedDraft, consequences, occurrenceWords, type ProposedChange } from '../io/proposedChange.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { draftStructureProblem } from '../state/draftStructure.ts'
import { useUi } from '../state/ui.ts'
import { applyDraft } from './applyDraft.ts'
import './proposedChange.css'

type Checked = { plan: ProposedChange; packs: readonly PackManifest[] } & ({ draft: Model; impact: ReturnType<typeof consequences> } | { problem: string })
const ONLY_ITEM: ReadonlySet<number> = new Set([0])
const countOf = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** Shows a change that holds one item, with what it does to the review, to accept in one step or discard. */
export function SingleChangeReview({ plan, packs, onApplied, onDiscard }: { plan: ProposedChange; packs: readonly PackManifest[]; onApplied: () => void; onDiscard: () => void }) {
  const viewOnly = useUi((state) => state.viewOnly)
  const [result, setResult] = useState<Checked>()
  const [refusal, setRefusal] = useState('')

  useEffect(() => {
    let isCurrent = true
    checkedDraft(plan, ONLY_ITEM, packs).then((draft) => {
      if (!isCurrent) return
      const problem = draftStructureProblem(plan.base, draft)
      setResult(problem ? { plan, packs, problem } : { plan, packs, draft, impact: consequences(plan.base, draft, packs) })
    }, (reason: unknown) => {
      if (isCurrent) setResult({ plan, packs, problem: reason instanceof Error ? reason.message : 'This change could not be checked.' })
    })
    return () => { isCurrent = false }
  }, [plan, packs])

  const item = plan.items[0]
  if (!item) return null
  // A result for an earlier drawing says nothing about this one.
  const checked = result?.plan === plan && result.packs === packs ? result : undefined
  const ready = checked && 'draft' in checked ? checked : undefined

  function accept() {
    if (!ready || useUi.getState().presenting) return
    const reason = applyDraft(plan.base, ready.draft)
    if (reason === null) onApplied()
    else setRefusal(reason)
  }

  return (
    <section className="proposal" aria-label="Suggested change">
      <div>
        <strong>{item.label}</strong>
        <div>{item.detail}</div>
      </div>
      <div role="status">
        {!checked && 'Checking the change…'}
        {ready && (
          <ul className="proposal__effects">
            {ready.impact.added > 0 && <li><strong>Adds {addedBlockerWords(ready.impact, 'blocking question')}</strong></li>}
            {ready.impact.occurrences > 0 && <li><strong>{occurrenceWords(ready.impact.occurrences)}</strong></li>}
            {ready.impact.worsened > 0 && <li><strong>Makes {countOf(ready.impact.worsened, 'question', 'questions')} worse</strong></li>}
            {ready.impact.settled > 0 && <li>Settles {countOf(ready.impact.settled, 'question', 'questions')}</li>}
            {item.unverified && <li>Nobody has confirmed this value yet</li>}
          </ul>
        )}
      </div>
      {checked && 'problem' in checked && <p role="alert">{checked.problem}</p>}
      {refusal && <p role="alert">{refusal}</p>}
      {viewOnly && <p>This diagram is view-only. Choose Edit diagram to accept the change.</p>}
      <div className="proposal__actions">
        {!viewOnly && <button type="button" className="button button--primary" disabled={!ready} onClick={accept}>Accept</button>}
        <button type="button" className="button" onClick={onDiscard}>Discard</button>
      </div>
    </section>
  )
}
