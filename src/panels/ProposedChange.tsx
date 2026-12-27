import { draftStructureProblem } from '../state/draftStructure.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import { acceptRest, allItems, checkedDraft, consequences, diagramProposal, draftRevision, handoffProposal, type ProposedChange } from '../io/proposedChange.ts'
import { editableFieldsOf, handoffReplyOf, targetTitleOf, type EditScope } from '../io/proposedChangeRequest.ts'
import type { Model } from '../model/types.ts'
import { packRegistry } from '../packs/appRegistry.ts'
import type { PackManifest } from '../packs/types.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { useUi } from '../state/ui.ts'
import { browserRevision } from './browserReview.ts'
import { ScopedEditRequest } from './ProposedChangeRequest.tsx'
import './proposedChange.css'

type Props = { mine: Model; packs: readonly PackManifest[] }
type Review = { selected: Set<number>; packs: readonly PackManifest[] } & (
  { draft: Model; impact: ReturnType<typeof consequences> } | { issue: string }
)
const problem = (reason: unknown) => (reason instanceof Error
  ? reason.message.replace(/operations\[(\d+)\]/g, (_, at) => `operation ${Number(at) + 1}`)
  : 'The proposal could not be checked.')

export function AgentProposal({ mine, packs }: Props) {
  const [text, setText] = useState('')
  const [revision, setRevision] = useState('')
  const [plan, setPlan] = useState<ProposedChange>()
  const [error, setError] = useState('')
  const [scope, setScope] = useState<EditScope>()
  const attempt = useRef(0)
  useEffect(() => {
    let live = true
    void draftRevision(mine).then(value => { if (live) setRevision(value) }).catch(() => { if (live) setRevision('Use a secure browser to check this revision.') })
    return () => { live = false }
  }, [mine])
  function edit(value: string) {
    attempt.current++
    setText(value)
    setPlan(undefined)
    setError('')
  }
  async function preview() {
    const token = ++attempt.current
    setError('')
    setPlan(undefined)
    try {
      const proposed = await handoffProposal(mine, handoffReplyOf(text), browserRevision(), scope)
      await checkedDraft(proposed, allItems(proposed), packs)
      if (token === attempt.current) setPlan(proposed)
    } catch (reason) {
      if (token === attempt.current) setError(problem(reason))
    }
  }
  const scopedField = scope && editableFieldsOf(packs, mine, scope).find((one) => one.field === scope.field)?.label
  return (
    <div className="proposal">
      <h3>Proposed change</h3>
      <p>Ask any AI chat to suggest one change: copy the request below into the chat, then paste its reply here. You can also paste a proposal from a coding agent.</p>
      <details><summary>Current export revision</summary><code>{revision}</code></details>
      <ScopedEditRequest mine={mine} packs={packs} onScope={setScope} />
      {scope && <p role="status" className="proposal__leaves">Only a reply that changes “{scopedField ?? scope.field}” on “{targetTitleOf(mine, scope) ?? scope.id}” is accepted.</p>}
      <label className="field">Reply from the chat or agent
        <textarea id="agent-handoff" className="text-input" rows={5} value={text} maxLength={150000} onChange={e => edit(e.target.value)} />
      </label>
      <button type="button" className="button" disabled={!text.trim()} onClick={() => void preview()}>{plan || error ? 'Re-check proposal' : 'Preview proposal'}</button>
      {error && <p role="alert">{error}</p>}
      {plan && <ProposalReview plan={plan} packs={packs} recheck={() => void preview()} />}
    </div>
  )
}

export function DiagramProposal({ mine, packs, other, name }: Props & { other: Model; name: string }) {
  const [base, setBase] = useState(mine)
  const plan = useMemo(() => diagramProposal(base, other, name), [base, other, name])
  return <ProposalReview plan={plan} packs={packs} recheck={() => setBase(mine)} />
}

/** Reviews a change item by item and applies what was accepted. `onApplied` is for a review outside the comparison sheets, which close themselves. */
export function ProposalReview({ plan, packs, recheck, onApplied }: { plan: ProposedChange; packs: readonly PackManifest[]; recheck: () => void; onApplied?: () => void }) {
  const live = useDiagram(state => state.model)
  const viewOnly = useUi(state => state.viewOnly)
  const openId = useDiagrams(state => state.id)
  const [origin] = useState(openId)
  const stale = live !== plan.base || openId !== origin
  const [accepted, setAccepted] = useState(new Set<number>())
  const [automatic, setAutomatic] = useState(new Set<number>())
  const [rejected, setRejected] = useState(new Set<number>())
  const [result, setReview] = useState<Review>()
  const [previous, setPrevious] = useState(plan)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [count, setCount] = useState(20)
  const host = useRef<HTMLElement>(null)
  const selected = useMemo(() => accepted.size ? accepted :
    new Set([...allItems(plan)].filter(i => !rejected.has(i) && !plan.items[i]?.optional)), [plan, accepted, rejected])

  const valid = result?.selected === selected && result.packs === packs ? result : undefined
  const issue = valid && 'issue' in valid ? valid.issue : ''
  const review = valid && 'draft' in valid ? valid : undefined
  if (previous !== plan) {
    setPrevious(plan)
    setAutomatic(new Set())
    setAccepted(new Set())
    setRejected(new Set())
    setNotice('')
    setCount(20)
  }
  useEffect(() => {
    host.current?.scrollIntoView({ block: 'start' })
  }, [plan])

  useEffect(() => {
    let current = true
    if (stale) return
    void checkedDraft(plan, selected, packs).then(draft => {
      if (!current) return
      const issue = draftStructureProblem(plan.base, draft)
      setReview(issue ? { selected, packs, issue } : { selected, packs, draft, impact: consequences(plan.base, draft, packs) })
    }).catch(reason => { if (current) setReview({ selected, packs, issue: problem(reason) }) })
    return () => { current = false }
  }, [plan, packs, selected, stale])

  function choose(index: number, yes: boolean) {
    setReview(undefined)
    setNotice('')
    if (yes && automatic.has(index)) {
      // Confirming an existing choice leaves the checked selection unchanged.
      setAutomatic(new Set([...automatic].filter(i => i !== index)))
      setNotice('Selection confirmed.')
      setAccepted(new Set(accepted))
      return
    }
    // A later manual decision can change the safety of every automatic choice.
    const keep = new Set([...accepted].filter(i => !automatic.has(i)))
    if (automatic.size) setNotice('Automatic choices cleared. Check the rest again with this selection.')
    setAutomatic(new Set())
    const skip = new Set(rejected)
    keep.delete(index)
    skip.delete(index)
    if (yes && !accepted.has(index)) keep.add(index)
    if (!yes && !rejected.has(index)) skip.add(index)
    setAccepted(keep)
    setRejected(skip)
  }

  const currentCheck = useRef(0)
  useEffect(() => () => { currentCheck.current++ }, [plan, packs, stale])
  async function rest() {
    const check = ++currentCheck.current
    setBusy(true)
    try {
      const next = await acceptRest(plan, accepted, rejected, packs)
      if (check !== currentCheck.current) return
      setAutomatic(new Set([...next].filter(i => automatic.has(i) || !accepted.has(i))))
      setNotice(`${next.size - accepted.size} more selected. Unverified values, structural changes and new or worse blockers need individual review.`)
      setReview(undefined)
      setAccepted(next)
    } catch (reason) {
      if (check === currentCheck.current) setNotice(problem(reason))
    } finally {
      setBusy(false)
    }
  }

  function apply() {
    const ui = useUi.getState()
    if (ui.presenting || (!onApplied && !ui.timeline && !ui.comparing)) return
    if (!review || !accepted.size || busy || stale || useDiagrams.getState().id !== origin) return
    if (packRegistry.activeFor(review.draft.packs).leftOut.length) {
      setNotice('Load the missing packs before applying this draft.')
      return
    }
    if (!useDiagram.getState().commitDraft(plan.base, review.draft)) {
      setNotice(draftStructureProblem(plan.base, review.draft) ?? 'Could not apply this draft. Check the current diagram and editing access.')
      return
    }
    if (onApplied) return onApplied()
    if (useUi.getState().timeline) useUi.getState().setTimeline(false)
    else useUi.getState().setComparing(false)
    useUi.getState().toast('info', 'Local draft updated. Review the questions before publishing.')
  }

  if (!plan.items.length) return <p className="dialog__text">No block or connection changes to apply.</p>
  const risk = review?.impact
  const unknowns = [...selected].filter(i => plan.items[i]?.unverified).length
  return (
    <section className="proposal" aria-label="Proposed change" ref={host}>
      <h3>Proposed change · {plan.source}</h3>
      {stale ? <div role="alert">The base diagram changed. No edits were applied. <button className="button" type="button" onClick={recheck}>Re-check</button></div> : <>
        <div role="status">
          {risk && <strong>{accepted.size ? 'Selected' : 'Proposed'} · Settles {risk.settled} {risk.settled === 1 ? 'question' : 'questions'} · Adds {risk.added} {risk.added === 1 ? 'blocker' : 'blockers'} · {risk.worsened} worse · {unknowns + risk.unverified} unverified</strong>}
          {issue || (!review && 'Checking the draft…')}
        </div>
        <p>Only the local draft changes. Publishing and approval are separate.</p>
        {!accepted.size && plan.items.some(item => item.optional) && <p>Possible renames and removals count only when selected.</p>}
        {!viewOnly && <button type="button" className="button" disabled={busy} onClick={() => void rest()}>Accept the rest</button>}
        {notice && <p role="status">{notice}</p>}
        <ol>
          {plan.items.slice(0, count).map((item, i) => (
            <li key={i}>
              <strong>{item.label}</strong>
              <div>{item.detail}</div>
              {item.unverified && <span>Unverified · Check the evidence</span>}
              {!viewOnly && <div className="proposal__actions">
                <button type="button" className="button" aria-pressed={accepted.has(i)} disabled={busy} onClick={() => choose(i, true)}>Accept</button>
                <button type="button" className="button" aria-pressed={rejected.has(i)} disabled={busy} onClick={() => choose(i, false)}>Reject</button>
              </div>}
            </li>
          ))}
        </ol>
        {count < plan.items.length && <button type="button" className="button" onClick={() => setCount(count + 20)}>Show more changes</button>}
        {viewOnly ? <p>This diagram is view-only.</p> :
          <button type="button" className="button button--primary" disabled={busy || !accepted.size || !review} onClick={apply}>Apply to local draft ({accepted.size})</button>}
      </>}
    </section>
  )
}
