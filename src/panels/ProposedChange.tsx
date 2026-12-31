import { X } from 'lucide-react'
import { ProposalViewport } from '../canvas/ProposalViewport.tsx'
import { draftStructureProblem } from '../state/draftStructure.ts'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { RefObject } from 'react'
import { acceptRest, allItems, checkedDraft, consequences, diagramProposal, draftRevision, handoffProposal, type ProposedChange } from '../io/proposedChange.ts'
import { editableFieldsOf, handoffReplyOf, targetTitleOf, type EditScope } from '../io/proposedChangeRequest.ts'
import { findingChanges, type FindingChanges } from '../io/findingChanges.ts'
import { changedBetween } from '../io/proposalChange.ts'
import { previewDelta, previewUnsupported } from '../canvas/previewDelta.ts'
import { useDecisionPopover } from '../canvas/decisionPopoverState.ts'
import type { Model } from '../model/types.ts'
import type { PackManifest } from '../packs/types.ts'
import { cancelAsk } from '../state/agentAsk.ts'
import { useDiagram } from '../state/store.ts'
import { useDiagrams } from '../state/diagrams.ts'
import { clearOnDiagramChange, useProposalPreview } from '../state/proposalPreview.ts'
import { useUi } from '../state/ui.ts'
import { blockingLabel, severityLabel } from '../rules/severity.ts'
import { findingKey, type Finding } from '../rules/types.ts'
import { applyDraft } from './applyDraft.ts'
import { browserRevision } from './browserReview.ts'
import { acceptGroup, addressedDecisions, couldNotRun, declineGroup, flowsOverRemoved, ghostIds, groupDeclined, hasContent, leftOutPacks, rowTarget, selectedItems, targetTitle, unresolvedDecisionLines, withoutGhosts, type RowTarget } from './proposedChange.ts'
import { ScopedEditRequest } from './ProposedChangeRequest.tsx'
import './proposedChange.css'

type Props = { mine: Model; packs: readonly PackManifest[] }
type Review = { selected: Set<number>; packs: readonly PackManifest[] } & (
  { draft: Model; impact: ReturnType<typeof consequences>; changes: FindingChanges } | { issue: string }
)
const problem = (reason: unknown) => (reason instanceof Error
  ? reason.message.replace(/operations\[(\d+)\]/g, (_, at) => `operation ${Number(at) + 1}`)
  : 'The proposal could not be checked.')
const NO_GHOSTS: ReadonlySet<string> = new Set()

/** Removes `owner`'s preview (restoring any earlier open review's preview) and drops its own ghosts from the selection when it is the active owner. */
function hidePreview(ghosts: RefObject<ReadonlySet<string>>, owner: symbol): void {
  const preview = useProposalPreview.getState()
  const wasActive = preview.owner === owner || preview.owner === null
  const left = wasActive ? withoutGhosts(useUi.getState().selected, new Set([...ghosts.current, ...ghostIds(preview.delta)])) : null
  preview.clear(owner)
  if (left) useUi.getState().select(left, { keepTab: true })
  ghosts.current = NO_GHOSTS
}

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
export function ProposalReview({ plan, packs, recheck, onApplied, onEdit, onDiscard, ownsAsk }: {
  plan: ProposedChange
  packs: readonly PackManifest[]
  recheck: () => void
  onApplied?: () => void
  /** Closes the review and keeps the proposal, for Edit the drawing: the person goes to draw, and the plan is made again when the review is next opened. */
  onEdit?: () => void
  /** Puts the proposal away, for Discard. Given where the host has a way to drop it; elsewhere the host's own button stands. */
  onDiscard?: () => void
  /** The host started an Ask for this proposal, which Edit the drawing and Discard end before the preview goes. */
  ownsAsk?: boolean
}) {
  const live = useDiagram(state => state.model)
  const viewOnly = useUi(state => state.viewOnly)
  const picked = useUi(state => state.selected)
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
  /** Whether the proposal is drawn on the canvas: on until the person turns it off, and kept so through a re-check of the same proposal; a new proposal starts shown. */
  const [shown, setShown] = useState(true)
  const host = useRef<HTMLElement>(null)
  const docked = Boolean(onEdit)
  /** Unique ownership token for this mounted review, so closing another review cannot clear this preview. */
  const [owner] = useState(() => Symbol('proposal-preview'))
  /** Every ghost drawn for this panel so far. */
  const ghosts = useRef<ReadonlySet<string>>(NO_GHOSTS)
  const selected = useMemo(() => selectedItems(plan, accepted, rejected), [plan, accepted, rejected])

  const valid = result?.selected === selected && result.packs === packs ? result : undefined
  const issue = valid && 'issue' in valid ? valid.issue : ''
  const review = valid && 'draft' in valid ? valid : undefined
  const delta = useMemo(() => (review ? previewDelta(plan.base, review.draft) : null), [plan.base, review])
  // A group or a note has no ghost, since only a block carries what one needs: such a proposal is read in the list, and the canvas stays editable.
  const unsupported = delta !== null && review !== undefined && previewUnsupported(delta, review.draft)
  // What the canvas could draw for this draft, turned on or off: something in it, and drawable.
  const drawable = delta !== null && !unsupported && hasContent(delta)
  // What it draws now. An empty delta is not drawn, since a lock that shows nothing would only hold the drawing back.
  const drawn = drawable && shown && !stale ? delta : null
  const addressed = review ? addressedDecisions(plan.base, review.changes, review.draft, packs) : []
  // The flows with a step on a connection the selection takes away. Inferred, not read from the problem's words: the reader warns
  // when a recorded step travels a connection the draft no longer has, and a warning stops the check, so such a step means the
  // problem is that warning (or a surer error that came first); the words themselves are not parsed.
  const stepFlows = useMemo(() => {
    if (!issue) return []
    try { return flowsOverRemoved(plan.base, changedBetween(plan.base, plan.build(selected)).connectionsRemoved) } catch { return [] }
  }, [issue, plan, selected])
  if (previous !== plan) {
    setPrevious(plan)
    setAutomatic(new Set())
    setAccepted(new Set())
    setRejected(new Set())
    setNotice('')
    setCount(20)
    // Another proposal is another preview: it starts shown, whatever the person made of the last one.
    setShown(true)
  }
  useEffect(() => {
    if (docked) host.current?.querySelector('.proposal__body')?.scrollTo(0, 0)
    else host.current?.scrollIntoView({ block: 'start' })
  }, [docked, plan])

  useEffect(() => {
    let current = true
    if (stale) return
    void checkedDraft(plan, selected, packs).then(draft => {
      if (!current) return
      const issue = draftStructureProblem(plan.base, draft)
      setReview(issue ? { selected, packs, issue } : { selected, packs, draft, impact: consequences(plan.base, draft, packs), changes: findingChanges(plan.base, draft, packs) })
    }).catch(reason => { if (current) setReview({ selected, packs, issue: problem(reason) }) })
    return () => { current = false }
  }, [plan, packs, selected, stale])

  // A preview never outlives the drawing it was made for, nor the panel that asked for it.
  useEffect(() => {
    const off = clearOnDiagramChange()
    return () => { off(); hidePreview(ghosts, owner) }
  }, [owner])

  // The preview follows the checked draft of the moment. Nothing is drawn, and the canvas is editable, while a new selection is
  // checked, when the check did not hold, when the proposal cannot be drawn, or when there is nothing in it to draw; a warning
  // stands in place of a preview and never locks.
  useEffect(() => {
    if (review && drawn) {
      ghosts.current = new Set([...ghosts.current, ...ghostIds(drawn)])
      useProposalPreview.getState().show(drawn, review.draft, owner)
      return
    }
    hidePreview(ghosts, owner)
    if (stale) return
    const warning = issue || (unsupported ? 'This proposal adds a group or a note, which cannot be previewed. Review the list instead.' : '')
    if (warning) useProposalPreview.getState().warn(warning, owner)
  }, [review, drawn, stale, unsupported, issue, owner])

  /** Marks a row's element on the canvas, as a review card does. A ghost is marked by its own id, which highlights it and nothing more. */
  function pick(target: RowTarget) {
    useUi.getState().select(target.kind === 'nodes' ? { nodes: [target.id] } : { edges: [target.id] }, { keepTab: true })
  }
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
    const kept = new Set([...accepted].filter(i => !automatic.has(i)))
    if (automatic.size) setNotice('Automatic choices cleared. Check the rest again with this selection.')
    setAutomatic(new Set())
    // The item goes with its whole group, as a reroute is declined or accepted whole.
    const next = yes ? acceptGroup(kept, rejected, plan, index) : declineGroup(kept, rejected, plan, index)
    setAccepted(next.accepted)
    setRejected(next.rejected)
  }

  const currentCheck = useRef(0)
  useEffect(() => () => { currentCheck.current++ }, [plan, packs, stale])
  async function rest() {
    const check = ++currentCheck.current
    setBusy(true)
    try {
      const next = await acceptRest(plan, accepted, rejected, packs)
      if (check !== currentCheck.current) return
      // Never expand acceptRest's verified set with acceptGroup: grouped items stay for individual review.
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
    const refusal = applyDraft(plan.base, review.draft)
    if (refusal !== null) return setNotice(refusal)
    hidePreview(ghosts, owner)
    if (onApplied) return onApplied()
    if (useUi.getState().timeline) useUi.getState().setTimeline(false)
    else useUi.getState().setComparing(false)
    useUi.getState().toast('info', 'Local draft updated. Review the questions before publishing.')
  }

  /** Ends the Ask the host made for this proposal, so no turn runs on for a proposal nobody is looking at; hiding the Ask alone would leave it running. */
  function endAsk() { if (ownsAsk) void cancelAsk() }
  function edit() { endAsk(); hidePreview(ghosts, owner); onEdit?.() }
  function discard() { endAsk(); hidePreview(ghosts, owner); onDiscard?.() }

  /** Opens a decision's rationale as the marker's popover does: its target in Properties, with a way back to the connection and the view as they were. */
  function viewDecision(decisionId: string, connectionId: string) {
    const target = plan.base.decisions?.find((one) => one.id === decisionId)?.target
    const ui = useUi.getState()
    const connection = plan.base.edges.find((one) => one.id === connectionId)
    const viewport = useDiagrams.getState().viewport
    if (connection && viewport) useDecisionPopover.getState().setReturn({ edgeId: connectionId, from: connection.from, to: connection.to, viewport })
    if (target !== undefined && plan.base.nodes.some((one) => one.id === target)) ui.select({ nodes: [target] }, { fromReview: true })
    else if (target !== undefined && plan.base.edges.some((one) => one.id === target)) ui.select({ edges: [target] }, { fromReview: true })
    else ui.select({}, { fromReview: true })
    // Properties is opened by name, so the panels that open by themselves on a desk open for a decision of the diagram too.
    useUi.setState({ panelOpen: true, tab: 'properties', panelsChosen: { ...ui.panelsChosen, panel: true } })
  }

  /** Opens the Flows tab on the flow whose step travels the connection the selection takes away. */
  function showInFlows(flowId: string) {
    const ui = useUi.getState()
    if (!ui.panelOpen) ui.togglePanel()
    ui.setTab('flows')
    ui.setFlow(flowId)
  }

  if (!plan.items.length) return <p className="dialog__text">No block or connection changes to apply.</p>
  const risk = review?.impact
  const assumptions = [...selected].filter(i => plan.items[i]?.unverified)
  const notRun = review && risk ? couldNotRun(risk.unverified, leftOutPacks(review.draft)) : null
  const unresolvedDecisions = review ? unresolvedDecisionLines(review.draft, packs) : []
  const group = plan.items[0]?.group
  const together = docked && group !== undefined && plan.items.length > 1 && plan.items.every(item => item.group === group)
  const choices = (i: number) => (
    <div className="proposal__actions">
      <button type="button" className="button" aria-pressed={accepted.has(i)} disabled={busy} onClick={() => choose(i, true)}>Accept</button>
      <button type="button" className="button" aria-pressed={rejected.has(i)} disabled={busy} onClick={() => choose(i, false)}>Reject</button>
    </div>
  )
  const tradeoff = (!docked && plan.reason !== undefined) || (review?.changes.added.length ?? 0) > 0
  return (
    <section className={docked ? 'proposal proposal--canvas' : 'proposal'} aria-label="Proposed change" ref={host}>
      {docked ? <>
        <ProposalViewport drawn={drawn} />
        <div className="proposal__heading">
          <h3>{plan.source}</h3>
          {drawable && !stale && <div role="group" aria-label="Compare views" className="proposal__views">
            <button type="button" aria-pressed={!shown} onClick={() => setShown(false)}>Original</button>
            <button type="button" aria-pressed={shown} onClick={() => setShown(true)}>Proposed</button>
          </div>}
          <button type="button" className="proposal__close" aria-label="Edit the drawing" title="Close review and edit the drawing" onClick={edit}><X size={18} /></button>
        </div>
      </> : <h3>Proposed change · {plan.source}</h3>}
      {stale ? <div role="alert">{onDiscard ? 'The drawing changed after this proposal was made. Ask again. ' : 'The base diagram changed. No edits were applied. '}
        {onDiscard ? <button className="button" type="button" onClick={discard}>Discard</button> : <button className="button" type="button" onClick={recheck}>Re-check</button>}</div> : <>
        <div className="proposal__body">
          <div role="status">
            {risk && docked && <strong>{risk.settled} resolved · {risk.added} new {risk.added === 1 ? 'blocker' : 'blockers'} · {risk.worsened > 0 && `${risk.worsened} worse · `}{assumptions.length + risk.unverified} unverified</strong>}
            {risk && !docked && <strong>{accepted.size ? 'Selected' : 'Proposed'} · Settles {risk.settled} {risk.settled === 1 ? 'question' : 'questions'} · Adds {risk.added} {risk.added === 1 ? 'blocker' : 'blockers'} · {risk.worsened} worse · {assumptions.length + risk.unverified} unverified</strong>}
            {issue || (!review && 'Checking the draft…')}
          </div>
          {issue && stepFlows.length > 0 && <button type="button" className="button" onClick={() => showInFlows(stepFlows[0]!.id)}>Show in Flows</button>}
          {review && drawable && !docked && <div className="proposal__actions">
            <button type="button" className="button" aria-pressed={shown} onClick={() => setShown(!shown)}>Show on the drawing</button>
          </div>}
          {!docked && <p>Only the local draft changes. Publishing and approval are separate.</p>}
          {docked && review && selected.size > 0 && plan.reason && <p className="proposal__reason"><strong>Trade-off </strong>{plan.reason}</p>}
          {review && (addressed.length > 0 || groupDeclined(plan, selected)) && <div className="proposal__part">
            <h4>Addresses</h4>
            {addressed.length === 0 ? <p>Declined. The conflict stays.</p> : <ul className="proposal__list">
              {addressed.map(({ finding, decision }) => (
                <li key={decision.id}>
                  <strong>{targetTitle(plan.base, finding.targetId)}</strong>
                  <span>{decision.statement}</span>
                  <button type="button" className="link-button" onClick={() => viewDecision(decision.id, finding.targetId)}>View decision</button>
                </li>
              ))}
            </ul>}
          </div>}
          {review && tradeoff && <details className="proposal__part" open={!docked}>
            <summary>{docked ? `New findings (${review.changes.added.length})` : 'Trade-off'}</summary>
            {!docked && plan.reason !== undefined && <p className="proposal__reason"><span className="proposal__lead">The proposer says:</span> {plan.reason}</p>}
            {review.changes.added.length > 0 && <ul className="proposal__findings">
              {review.changes.added.map((finding) => <ProposedFinding key={findingKey(finding)} finding={finding} model={review.draft} />)}
            </ul>}
          </details>}
          {review && assumptions.length > 0 && <details className="proposal__part" open={!docked}>
            <summary>Unresolved assumptions ({assumptions.length})</summary>
            <ul className="proposal__list">{assumptions.map(i => <li key={i}>{plan.items[i]!.label}</li>)}</ul>
          </details>}
          {notRun !== null && <p><strong>Could not run:</strong> {notRun}.</p>}
          {unresolvedDecisions.length > 0 && <div className="proposal__part">
            <h4>Could not check</h4>
            <ul className="proposal__list">{unresolvedDecisions.map((line) => <li key={line}>{line}</li>)}</ul>
          </div>}
          {!accepted.size && plan.items.some(item => item.optional) && <p>Possible renames and removals count only when selected.</p>}
          {!viewOnly && !together && <button type="button" className="button" disabled={busy} onClick={() => void rest()}>Accept the rest</button>}
          {notice && <p role="status">{notice}</p>}
          <ol className="proposal__items">
            {plan.items.slice(0, count).map((item, i) => {
              // A row marks its element while the canvas can show it: a ghost only while its preview is drawn.
              const target = rowTarget(plan, i, drawn)
              const marked = target !== null && picked[target.kind].includes(target.id)
              return (
                <li key={i} className={marked ? 'is-picked' : undefined}>
                  {target ? <button type="button" className="link-button proposal__pick" title="Mark it on the canvas" onClick={() => pick(target)}><strong>{item.label}</strong></button> : <strong>{item.label}</strong>}
                  {docked ? <details><summary>{item.unverified ? 'Unverified · Inspect edit' : 'Inspect edit'}</summary>{item.detail}</details> : <>
                    <div>{item.detail}</div>
                    {item.unverified && <span>Unverified · Check the evidence</span>}
                  </>}
                  {!viewOnly && !together && choices(i)}
                </li>
              )
            })}
          </ol>
          {count < plan.items.length && <button type="button" className="button" onClick={() => setCount(count + 20)}>Show more changes</button>}
        </div>
        <div className="proposal__footer">
          {together && !viewOnly && <div role="group" aria-label="Review linked changes" className="proposal__group">
            <strong>{plan.items.length} linked changes</strong>{choices(0)}
          </div>}
          <div className="proposal__actions">
            {viewOnly ? <p>This diagram is view-only.</p> :
              <button type="button" className="button button--primary" disabled={busy || !accepted.size || !review} onClick={apply}>Apply to local draft{(!docked || accepted.size > 0) && ` (${accepted.size})`}</button>}
            {onDiscard && <button type="button" className="button" onClick={discard}>Discard</button>}
          </div>
        </div>
      </>}
    </section>
  )
}

/** A question the engine asks of the proposed drawing and not of the current one, drawn as a review card is. It can be read and opened; nothing here is put aside or answered, since the drawing it asks about is not the one on screen. */
function ProposedFinding({ finding, model }: { finding: Finding; model: Model }) {
  const impact = finding.kind !== 'invariant' ? 'Suggestion · does not block checks' : finding.outcome === 'unverified' ? 'Needs confirmation · blocks checks' : 'Rule broken · blocks checks'
  return (
    <li className={`finding is-${finding.severity}`}>
      <div className="finding__main">
        <span className="finding__top">
          <span className="finding__severity">{severityLabel(finding.severity)}</span>
          <span className="finding__subject"><span className="finding__target">{targetTitle(model, finding.targetId)}</span></span>
        </span>
        <span className="finding__kind" title={blockingLabel(finding)}>{impact}</span>
        <span className="finding__question">{finding.question}</span>
      </div>
      <details className="proposal__why">
        <summary className="link-button">Why this question</summary>
        <p>{finding.why}</p>
        {finding.suggestion !== undefined && <p>{finding.suggestion}</p>}
      </details>
    </li>
  )
}
